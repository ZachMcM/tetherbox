import type { AppApiHandlers } from "@tetherbox/core";
import type { BrowserSessions } from "../../../browser/sessions.ts";
import type { BrowserSignIns } from "../../../browser/sign-ins.ts";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import type { CliAuthFlows } from "../../../clis/auth-flows.ts";
import type { CliInstallJobs } from "../../../clis/install-jobs.ts";
import type { CliStatusProbe } from "../../../clis/status.ts";
import type { DaemonConfig } from "../../../config.ts";
import type { DaemonDb } from "../../../db/database.ts";
import type { DaemonEventBus } from "../../../events.ts";
import type { LlmOAuth } from "../../../credentials/llm-oauth.ts";
import type { LlmWebAuthManager } from "../../../credentials/llm-web-auth.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { Poller } from "../../../jobs/poller.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { ProfileSecretStores, SecretStore } from "../../../credentials/secret-store.ts";
import type { CliCatalog } from "../../../clis/cli-catalog.ts";
import type { Starters } from "../../../profiles/starters.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { createBrowserHandlers } from "./browser.ts";
import { createCliHandlers } from "./clis.ts";
import { createCredentialHandlers } from "./credentials.ts";
import { createLlmHandlers } from "./llm.ts";
import { createOAuthHandlers } from "./oauth.ts";
import { createProfileHandlers } from "./profiles.ts";
import { createSecretHandlers } from "./secrets.ts";
import { createSessionHandlers } from "./sessions.ts";
import { createSettingsHandlers } from "./settings.ts";
import { createStarterHandlers } from "./starters.ts";

export interface AppHandlerDeps {
  config: DaemonConfig;
  db: DaemonDb;
  events: DaemonEventBus;
  registry: ProfileRegistry;
  scheduler: Scheduler;
  poller: Poller;
  reminders: ReminderStore;
  turns: TurnRunner;
  secrets: SecretStore;
  profileSecrets: ProfileSecretStores;
  llmOAuth: LlmOAuth;
  llmWebAuth: LlmWebAuthManager;
  oauth: OAuthStore;
  cliStatus: CliStatusProbe;
  cliInstalls: CliInstallJobs;
  cliAuthFlows: CliAuthFlows;
  agentRunner: AgentProcessRunner;
  browserSessions: BrowserSessions;
  browserSignIns: BrowserSignIns;
  starters: Starters;
  clis: CliCatalog;
}

export function createAppHandlers(deps: AppHandlerDeps): AppApiHandlers {
  const { db } = deps;

  return {
    settings: createSettingsHandlers({ ...deps, settings: db.settings }),
    profiles: createProfileHandlers({
      ...deps,
      sessions: db.sessions,
      records: db.profiles,
    }),
    starters: createStarterHandlers(deps),
    clis: createCliHandlers(deps),
    browser: createBrowserHandlers(deps),
    sessions: createSessionHandlers({ ...deps, sessions: db.sessions }),
    secrets: createSecretHandlers(deps),
    credentials: createCredentialHandlers(deps),
    llm: createLlmHandlers({ ...deps, favoriteModels: db.favoriteModels }),
    oauth: createOAuthHandlers(deps),
  };
}
