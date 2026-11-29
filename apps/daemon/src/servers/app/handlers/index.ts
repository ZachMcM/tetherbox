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
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { IntegrationCatalog } from "../../../profiles/integration-catalog.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import type { VapidKeys } from "../../../credentials/vapid.ts";
import { createBrowserHandlers } from "./browser.ts";
import { createCliHandlers } from "./clis.ts";
import { createLlmHandlers } from "./llm.ts";
import { createOAuthHandlers } from "./oauth.ts";
import { createProfileHandlers } from "./profiles.ts";
import { createPushHandlers } from "./push.ts";
import { createSecretHandlers } from "./secrets.ts";
import { createSessionHandlers } from "./sessions.ts";
import { createSettingsHandlers } from "./settings.ts";
import { createIntegrationHandlers } from "./integrations.ts";

export interface AppHandlerDeps {
  config: DaemonConfig;
  vapidKeys: VapidKeys;
  db: DaemonDb;
  events: DaemonEventBus;
  registry: ProfileRegistry;
  scheduler: Scheduler;
  poller: Poller;
  reminders: ReminderStore;
  turns: TurnRunner;
  secrets: SecretStore;
  llmOAuth: LlmOAuth;
  llmWebAuth: LlmWebAuthManager;
  oauth: OAuthStore;
  cliStatus: CliStatusProbe;
  cliInstalls: CliInstallJobs;
  cliAuthFlows: CliAuthFlows;
  agentRunner: AgentProcessRunner;
  browserSessions: BrowserSessions;
  browserSignIns: BrowserSignIns;
  catalog: IntegrationCatalog;
}

export function createAppHandlers(deps: AppHandlerDeps): AppApiHandlers {
  const { db } = deps;

  return {
    settings: createSettingsHandlers({ settings: db.settings }),
    profiles: createProfileHandlers({
      ...deps,
      sessions: db.sessions,
      records: db.profiles,
      integrationCopies: db.integrationCopies,
    }),
    integrations: createIntegrationHandlers(deps),
    clis: createCliHandlers(deps),
    browser: createBrowserHandlers(deps),
    sessions: createSessionHandlers({ ...deps, sessions: db.sessions }),
    secrets: createSecretHandlers(deps),
    llm: createLlmHandlers({ ...deps, favoriteModels: db.favoriteModels }),
    oauth: createOAuthHandlers(deps),
    push: createPushHandlers({ ...deps, pushSubscriptions: db.pushSubscriptions }),
  };
}
