import { serve } from "@hono/node-server";
import { loadOrCreateAppToken } from "./servers/app/app-token.ts";
import { createProfileHandlers } from "./servers/app/handlers/profiles.ts";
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
import { reconcileProfileRecords } from "./profiles/records.ts";
import { IntegrationRegistry } from "./profiles/integrations.ts";
import { ProfileRegistry } from "./profiles/registry.ts";
import { createPublicServer } from "./servers/public/server.ts";
import { ReminderStore } from "./jobs/reminders.ts";
import { Scheduler } from "./jobs/scheduler.ts";
import { CliCatalog } from "./clis/cli-catalog.ts";
import type { SecretStore } from "./credentials/secret-store.ts";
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
  const registry = new ProfileRegistry(config.profilesDir);
  const agentRunner = new AgentProcessRunner(config.agent.user);
  const integrations = await IntegrationRegistry.open({
    dir: config.integrationsDir,
    runner: agentRunner,
    table: db.profileIntegrations,
  });
  const clis = new CliCatalog(integrations);
  const cliStatus = new CliStatusProbe({ runner: agentRunner, clis });
  const cliInstalls = new CliInstallJobs({ runner: agentRunner, clis, events });
  const cliAuthFlows = new CliAuthFlows({ runner: agentRunner, clis, events });
  const scheduler = new Scheduler(
    (profile, name, job) => {
      turns.enqueue(
        profile.id,
        { kind: "cron", job: name, prompt: job.prompt },
        { sessionId: job.sessionId },
      );
    },
    () => db.settings.userTimezone(),
  );
  const poller = new Poller({
    table: db.pollJobs,
    runner: agentRunner,
    profileDir: (profileId) => registry.get(profileId)?.dir,
    onFire(profileId, registered, outcome) {
      if (
        registry.get(profileId) !== undefined &&
        db.sessions.get(registered.sessionId) !== undefined
      ) {
        turns.enqueue(
          profileId,
          { kind: "poll", job: registered.name, prompt: registered.job.prompt, ...outcome },
          { sessionId: registered.sessionId },
        );
      }
    },
  });
  const reminders = new ReminderStore(db.reminders, (profileId, reminder) => {
    const profile = registry.get(profileId);

    if (profile !== undefined && db.sessions.get(reminder.sessionId) !== undefined) {
      turns.enqueue(
        profileId,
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
  const turns = new TurnRunner({
    config,
    integrations,
    registry,
    llmOAuth,
    sessions: db.sessions,
    runs: db.runs,
    profiles: db.profiles,
    settings: db.settings,
    events,
    telemetry,
    async onProfileReloaded(profile) {
      return scheduler.sync(profile);
    },
    onIntegrationsReloaded: ({ mcpServers }) =>
      dropStaleMcpCredentials({ oauth, secrets, mcpServers }),
  });

  const reloadAll = async () => {
    const issues = await registry.loadAll();

    await reconcileProfileRecords({
      profilesDir: config.profilesDir,
      registry,
      table: db.profiles,
    });

    issues.push(...(await integrations.reload()).issues);
    issues.push(...scheduler.syncAll(registry.all()));

    for (const issue of issues) {
      console.warn(`${issue.file}: ${issue.message}`);
    }
  };

  await reloadAll();
  poller.loadAll();
  reminders.loadAll();
  telemetry.start();

  const shutdownController = new AbortController();
  const profiles = createProfileHandlers({
    integrations,
    config,
    sessions: db.sessions,
    records: db.profiles,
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
    turns,
    poller,
    reminders,
    profiles,
  });
  const publicServer = serve({
    fetch: createPublicServer({ registry, secrets, turns }).fetch,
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
    profiles,
    shutdownSignal: shutdownController.signal,
  });
  const appServer = serve({ fetch: app.fetch, hostname: config.appHost, port: config.appPort });

  console.log(
    `tetherbox daemon serving ${registry.all().length} profile(s) (app http://${config.appHost}:${config.appPort}, public http://${config.publicHost}:${config.publicPort})`,
  );

  let shutdownPromise: Promise<void> | undefined;
  const shutdown = () => {
    shutdownPromise ??= (async () => {
      telemetry.stop();
      scheduler.stopAll();
      poller.stopAll();
      reminders.stopAll();
      llmWebAuth.stopAll();
      cliInstalls.stop();
      cliAuthFlows.stop();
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
