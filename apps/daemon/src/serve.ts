import { serve } from "@hono/node-server";
import { loadOrCreateAppToken } from "./servers/app/app-token.ts";
import { createAppServer } from "./servers/app/server.ts";
import { BrowserSessions } from "./browser/sessions.ts";
import { BrowserSignIns } from "./browser/sign-ins.ts";
import { AgentProcessRunner } from "./clis/agent-process.ts";
import { CliAuthFlows } from "./clis/auth-flows.ts";
import { CliInstallJobs } from "./clis/install-jobs.ts";
import { seedProfileHomes } from "./clis/profile-homes.ts";
import { CliStatusProbe } from "./clis/status.ts";
import type { DaemonConfig } from "./config.ts";
import { openDaemonDb } from "./db/database.ts";
import { DaemonEventBus } from "./events.ts";
import { startInternalServer } from "./servers/internal/server.ts";
import type { LlmOAuth } from "./credentials/llm-oauth.ts";
import { LlmWebAuthManager } from "./credentials/llm-web-auth.ts";
import { dropStaleMcpCredentials } from "./credentials/mcp-logins.ts";
import { migrateVmCredentialsToProfiles } from "./credentials/migrate-to-profiles.ts";
import type { OAuthStore } from "./credentials/oauth-store.ts";
import { Poller } from "./jobs/poller.ts";
import { migrateProfilesToStarters } from "./profiles/migrate-starters.ts";
import { reconcileProfileRecords } from "./profiles/records.ts";
import { ProfileRegistry } from "./profiles/registry.ts";
import { createPublicServer } from "./servers/public/server.ts";
import { ReminderStore } from "./jobs/reminders.ts";
import { Scheduler } from "./jobs/scheduler.ts";
import { Starters } from "./profiles/starters.ts";
import { CliCatalog } from "./clis/cli-catalog.ts";
import type { ProfileSecretStores, SecretStore } from "./credentials/secret-store.ts";
import { TurnRunner } from "./sessions/turns.ts";

export interface DaemonStores {
  secrets: SecretStore;
  profileSecrets: ProfileSecretStores;
  llmOAuth: LlmOAuth;
  oauth: OAuthStore;
}

export async function serveDaemon(
  config: DaemonConfig,
  { secrets, profileSecrets, llmOAuth, oauth }: DaemonStores,
): Promise<void> {
  await migrateVmCredentialsToProfiles(config);

  const appToken = loadOrCreateAppToken(config.dataDir);
  const db = openDaemonDb(config.dataDir);
  const resetCount = db.sessions.resetRunning();

  if (resetCount > 0) {
    console.warn(`reset ${resetCount} stale running session(s) from a previous daemon run`);
  }

  const events = new DaemonEventBus();
  const llmWebAuth = new LlmWebAuthManager({ llmOAuth, allowLoopback: config.llmOAuthLoopback });
  const registry = new ProfileRegistry(config.profilesDir);
  const starters = new Starters({
    onAdded: (starter) => cliInstalls.startIfMissing(starter.id),
  });
  const clis = new CliCatalog(registry);
  const agentRunner = new AgentProcessRunner(config.agent.user);
  const browserSessions = new BrowserSessions({
    runner: agentRunner,
    bin: config.agent.browserBin,
  });
  const browserSignIns = new BrowserSignIns({ browserSessions });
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
    browserSessions,
    sessions: db.sessions,
    profiles: db.profiles,
    settings: db.settings,
    events,
    async onProfileReloaded(profile) {
      const issues = scheduler.sync(profile);

      await dropStaleMcpCredentials({ oauth, secrets: profileSecrets(profile.id), profile }).catch(
        (error: unknown) => {
          console.warn(`could not check MCP credentials for profile ${profile.id}`, error);
        },
      );

      return issues;
    },
  });

  const reloadAll = async () => {
    const issues = await registry.loadAll();

    await reconcileProfileRecords({
      dataDir: config.dataDir,
      profilesDir: config.profilesDir,
      registry,
      table: db.profiles,
    });

    issues.push(...scheduler.syncAll(registry.all()));

    for (const issue of issues) {
      console.warn(`${issue.file}: ${issue.message}`);
    }
  };

  await migrateProfilesToStarters(config.profilesDir);
  await reloadAll();
  await seedProfileHomes(
    agentRunner,
    registry.all().map((profile) => profile.id),
  );
  poller.loadAll();
  reminders.loadAll();

  const shutdownController = new AbortController();
  const internal = await startInternalServer({
    socketPath: config.socketPath,
    profilesDir: config.profilesDir,
    registry,
    secrets,
    profileSecrets,
    llmOAuth,
    oauth,
    turns,
    poller,
    reminders,
    starters,
    cliInstalls,
  });
  const publicServer = serve({
    fetch: createPublicServer({ registry, profileSecrets, turns }).fetch,
    hostname: config.publicHost,
    port: config.publicPort,
  });
  const { app, injectWebSocket } = createAppServer({
    config,
    appToken,
    db,
    events,
    registry,
    scheduler,
    poller,
    reminders,
    turns,
    secrets,
    profileSecrets,
    llmOAuth,
    llmWebAuth,
    oauth,
    cliStatus,
    cliInstalls,
    cliAuthFlows,
    agentRunner,
    browserSessions,
    browserSignIns,
    starters,
    clis,
    shutdownSignal: shutdownController.signal,
  });
  const appServer = serve({ fetch: app.fetch, hostname: config.appHost, port: config.appPort });

  injectWebSocket(appServer);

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
      browserSignIns.stop();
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
