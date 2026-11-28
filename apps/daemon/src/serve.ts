import { serve } from "@hono/node-server";
import { loadOrCreateAppToken } from "./servers/app/app-token.ts";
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
import type { OAuthStore } from "./credentials/oauth-store.ts";
import { Poller } from "./jobs/poller.ts";
import { migrateToIntegrations } from "./profiles/migrate-integrations.ts";
import { importProfileRecord, reconcileProfileRecords } from "./profiles/records.ts";
import { ProfileRegistry } from "./profiles/registry.ts";
import { createPublicServer } from "./servers/public/server.ts";
import { ReminderStore } from "./jobs/reminders.ts";
import { Scheduler } from "./jobs/scheduler.ts";
import { IntegrationCatalog } from "./profiles/integration-catalog.ts";
import type { SecretStore } from "./credentials/secret-store.ts";
import { TurnRunner } from "./sessions/turns.ts";
import { loadOrCreateVapidKeys } from "./credentials/vapid.ts";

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
  const vapidKeys = loadOrCreateVapidKeys(config.dataDir);
  const db = openDaemonDb(config.dataDir);
  const resetCount = db.sessions.resetRunning();

  if (resetCount > 0) {
    console.warn(`reset ${resetCount} stale running session(s) from a previous daemon run`);
  }

  const events = new DaemonEventBus();
  const llmWebAuth = new LlmWebAuthManager({ llmOAuth, allowLoopback: config.llmOAuthLoopback });
  const catalog = new IntegrationCatalog(config.dataDir);
  const agentRunner = new AgentProcessRunner(config.agent.user);
  const cliStatus = new CliStatusProbe({ runner: agentRunner, catalog });
  const cliInstalls = new CliInstallJobs({ runner: agentRunner, catalog, events });
  const cliAuthFlows = new CliAuthFlows({ runner: agentRunner, catalog, events });
  const registry = new ProfileRegistry(config.profilesDir);
  const scheduler = new Scheduler((profile, name, job) => {
    turns.enqueue(
      profile.id,
      { kind: "cron", job: name, prompt: job.prompt },
      { sessionId: job.sessionId },
    );
  });
  const poller = new Poller({
    table: db.pollJobs,
    runner: agentRunner,
    profileDir: (profileId) => registry.get(profileId)?.dir,
    onFire(profileId, registered, outcome) {
      if (registry.get(profileId) !== undefined) {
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

    if (profile !== undefined) {
      turns.enqueue(
        profileId,
        { kind: "reminder", name: reminder.name, prompt: reminder.prompt },
        { sessionId: reminder.sessionId },
      );
    }
  });
  const turns = new TurnRunner({
    config,
    registry,
    llmOAuth,
    sessions: db.sessions,
    profiles: db.profiles,
    settings: db.settings,
    events,
    onProfileReloaded: async (profile) => {
      await importProfileRecord({ profile, table: db.profiles });

      return [...scheduler.sync(profile), ...(await catalog.sync(profile))];
    },
  });

  const reloadAll = async () => {
    const issues = [
      ...(await migrateToIntegrations(config)),
      ...(await catalog.load()),
      ...(await registry.loadAll()),
    ];

    await reconcileProfileRecords({
      profilesDir: config.profilesDir,
      registry,
      table: db.profiles,
    });

    issues.push(...scheduler.syncAll(registry.all()));

    for (const profile of registry.all()) {
      issues.push(...(await catalog.sync(profile)));
    }

    for (const issue of issues) {
      console.warn(`${issue.file}: ${issue.message}`);
    }
  };

  await reloadAll();
  poller.loadAll();
  reminders.loadAll();

  const shutdownController = new AbortController();
  const internal = await startInternalServer({
    socketPath: config.socketPath,
    registry,
    secrets,
    llmOAuth,
    oauth,
    turns,
    poller,
    reminders,
  });
  const publicServer = serve({
    fetch: createPublicServer({ registry, secrets, turns }).fetch,
    hostname: config.publicHost,
    port: config.publicPort,
  });
  const appServer = serve({
    fetch: createAppServer({
      config,
      appToken,
      vapidKeys,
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
      catalog,
      shutdownSignal: shutdownController.signal,
    }).fetch,
    hostname: config.appHost,
    port: config.appPort,
  });

  console.log(
    `tetherbox daemon serving ${registry.all().length} profile(s) (app http://${config.appHost}:${config.appPort}, public http://${config.publicHost}:${config.publicPort})`,
  );

  let shutdownPromise: Promise<void> | undefined;
  const shutdown = () => {
    shutdownPromise ??= (async () => {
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

  process.once("SIGTERM", () => void shutdown());
  process.once("SIGINT", () => void shutdown());
}
