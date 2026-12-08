import { serve } from "@hono/node-server";
import { DEFAULT_MCP_ELICITATION_POLICY } from "@tetherbox/core";
import { loadOrCreateAppToken } from "./servers/app/app-token.ts";
import { createBotHandlers } from "./servers/app/handlers/bots.ts";
import { createAppServer } from "./servers/app/server.ts";
import { AgentProcessRunner } from "./clis/agent-process.ts";
import { CliAuthFlows } from "./clis/auth-flows.ts";
import { CliInstallJobs } from "./clis/install-jobs.ts";
import { CliStatusProbe } from "./clis/status.ts";
import type { DaemonConfig } from "./config.ts";
import { openDaemonDb } from "./db/database.ts";
import { DaemonEventBus } from "./events.ts";
import { startInternalServer } from "./servers/internal/server.ts";
import type { LlmOAuth } from "./credentials/llm-oauth.ts";
import { LlmWebAuthManager } from "./credentials/llm-web-auth.ts";
import { dropStaleMcpCredentials } from "./credentials/mcp-logins.ts";
import type { OAuthStore } from "./credentials/oauth-store.ts";
import { Poller } from "./jobs/poller.ts";
import { reconcileBotRecords } from "./bots/records.ts";
import { IntegrationRegistry } from "./bots/integrations.ts";
import { BotRegistry } from "./bots/registry.ts";
import { createPublicServer } from "./servers/public/server.ts";
import { ReminderStore } from "./jobs/reminders.ts";
import { Scheduler } from "./jobs/scheduler.ts";
import { CliCatalog } from "./clis/cli-catalog.ts";
import type { SecretStore } from "./credentials/secret-store.ts";
import { ChannelManager } from "./channels/manager.ts";
import { McpElicitationStore } from "./sessions/elicitations.ts";
import { RunNotifications } from "./sessions/run-notifications.ts";
import { TurnRunner } from "./sessions/turns.ts";
import { Telemetry } from "./telemetry.ts";

export interface DaemonStores {
  secrets: SecretStore;
  llmOAuth: LlmOAuth;
  oauth: OAuthStore;
}

export async function serveDaemon(
  config: DaemonConfig,
  { secrets, llmOAuth, oauth }: DaemonStores,
): Promise<void> {
  const appToken = loadOrCreateAppToken(config.dataDir);
  const db = openDaemonDb(config.dataDir);
  const resetCount = db.sessions.resetRunning();

  if (resetCount > 0) {
    console.warn(`reset ${resetCount} stale running session(s) from a previous daemon run`);
  }

  db.runs.failUnfinished();

  const events = new DaemonEventBus();
  const llmWebAuth = new LlmWebAuthManager({ llmOAuth, allowLoopback: config.llmOAuthLoopback });
  const registry = new BotRegistry(config.botsDir);
  const agentRunner = new AgentProcessRunner(config.agent.user);
  const integrations = await IntegrationRegistry.open({
    dir: config.integrationsDir,
    runner: agentRunner,
    table: db.botIntegrations,
  });
  const elicitations = new McpElicitationStore({
    events,
    getPolicy(botId, serverName) {
      const enabled = integrations
        .enabledRefs(botId)
        .some((ref) => ref.kind === "mcp" && ref.name === serverName);

      return enabled ? db.mcpPolicies.get(serverName) : DEFAULT_MCP_ELICITATION_POLICY;
    },
  });
  const clis = new CliCatalog(integrations);
  const cliStatus = new CliStatusProbe({ runner: agentRunner, clis });
  const cliInstalls = new CliInstallJobs({ runner: agentRunner, clis, events });
  const cliAuthFlows = new CliAuthFlows({ runner: agentRunner, clis, events });
  const scheduler = new Scheduler(
    (bot, name, job) => {
      try {
        return turns.enqueue(
          bot.id,
          { kind: "cron", job: name, prompt: job.prompt },
          { sessionId: job.sessionId },
        ).done;
      } catch (error) {
        console.error(`cron job ${bot.id}/${name} could not enqueue turn`, error);

        return undefined;
      }
    },
    () => db.settings.userTimezone(),
  );
  const poller = new Poller({
    table: db.pollJobs,
    runner: agentRunner,
    botDir: (botId) => registry.get(botId)?.dir,
    onFire(botId, registered, outcome) {
      if (
        registry.get(botId) !== undefined &&
        db.sessions.get(registered.sessionId) !== undefined
      ) {
        turns.enqueue(
          botId,
          { kind: "poll", job: registered.name, prompt: registered.job.prompt, ...outcome },
          { sessionId: registered.sessionId },
        );
      }
    },
  });
  const reminders = new ReminderStore(db.reminders, (botId, reminder) => {
    const bot = registry.get(botId);

    if (bot !== undefined && db.sessions.get(reminder.sessionId) !== undefined) {
      turns.enqueue(
        botId,
        { kind: "reminder", name: reminder.name, prompt: reminder.prompt },
        { sessionId: reminder.sessionId },
      );
    }
  });
  const telemetry = new Telemetry({
    config: config.telemetry,
    settings: db.settings,
    registry,
    integrations,
    pollJobs: db.pollJobs,
    reminders: db.reminders,
  });
  const notifications = new RunNotifications({ sessions: db.sessions, turns: () => turns });
  const channels = new ChannelManager({
    config,
    table: db.channels,
    sessions: db.sessions,
    events,
    elicitations,
    hasBot: (botId) => registry.get(botId) !== undefined,
    turns: () => turns,
  });
  const turns = new TurnRunner({
    config,
    integrations,
    registry,
    llmOAuth,
    sessions: db.sessions,
    runs: db.runs,
    bots: db.bots,
    settings: db.settings,
    events,
    elicitations,
    telemetry,
    surfaceFor: (sessionId) => channels.surfaceFor(sessionId),
    onTurnSettled(turn) {
      notifications.onTurnSettled(turn);
      channels.onTurnSettled(turn);
    },
    async onBotReloaded(bot) {
      return scheduler.sync(bot);
    },
    onIntegrationsReloaded: async ({ mcpServers }) => {
      db.mcpPolicies.pruneMissing(new Set(mcpServers.keys()));
      await dropStaleMcpCredentials({ oauth, secrets, mcpServers });
    },
  });

  const reloadAll = async () => {
    const issues = await registry.loadAll();

    await reconcileBotRecords({
      botsDir: config.botsDir,
      registry,
      table: db.bots,
    });

    const loadedIntegrations = await integrations.reload();

    db.mcpPolicies.pruneMissing(new Set(loadedIntegrations.mcpServers.keys()));
    issues.push(...loadedIntegrations.issues);
    issues.push(...scheduler.syncAll(registry.all()));

    for (const issue of issues) {
      console.warn(`${issue.file}: ${issue.message}`);
    }
  };

  await reloadAll();
  poller.loadAll();
  reminders.loadAll();
  telemetry.start();
  await channels.start();

  const shutdownController = new AbortController();
  const bots = createBotHandlers({
    integrations,
    config,
    runner: agentRunner,
    sessions: db.sessions,
    records: db.bots,
    events,
    registry,
    scheduler,
    poller,
    reminders,
    turns,
  });
  const internal = await startInternalServer({
    socketPath: config.socketPath,
    config,
    db,
    integrations,
    cliStatus,
    registry,
    secrets,
    llmOAuth,
    oauth,
    elicitations,
    turns,
    notifications,
    poller,
    reminders,
    bots,
  });
  const publicServer = serve({
    fetch: createPublicServer({ registry, secrets, turns, channels }).fetch,
    hostname: config.publicHost,
    port: config.publicPort,
  });
  const app = createAppServer({
    config,
    appToken,
    integrations,
    db,
    events,
    registry,
    scheduler,
    poller,
    reminders,
    elicitations,
    turns,
    secrets,
    llmOAuth,
    llmWebAuth,
    oauth,
    cliStatus,
    cliInstalls,
    cliAuthFlows,
    agentRunner,
    clis,
    bots,
    channels,
    shutdownSignal: shutdownController.signal,
  });
  const appServer = serve({ fetch: app.fetch, hostname: config.appHost, port: config.appPort });

  console.log(
    `tetherbox daemon serving ${registry.all().length} bot(s) (app http://${config.appHost}:${config.appPort}, public http://${config.publicHost}:${config.publicPort})`,
  );

  let shutdownPromise: Promise<void> | undefined;
  const shutdown = () => {
    shutdownPromise ??= (async () => {
      telemetry.stop();
      scheduler.stopAll();
      poller.stopAll();
      reminders.stopAll();
      await channels.stop();
      llmWebAuth.stopAll();
      cliInstalls.stop();
      cliAuthFlows.stop();
      elicitations.stopAll();
      shutdownController.abort();
      internal.close();
      publicServer.close();
      appServer.close();
      await turns.shutdown();
      db.close();
    })();

    return shutdownPromise;
  };

  const exitAfterShutdown = () => {
    shutdown().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error("tetherbox daemon shutdown failed", error);
        process.exit(1);
      },
    );
  };

  process.once("SIGTERM", exitAfterShutdown);
  process.once("SIGINT", exitAfterShutdown);
}
