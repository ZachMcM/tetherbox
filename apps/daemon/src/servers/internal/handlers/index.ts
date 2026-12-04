import type { InternalApiHandlers } from "@tetherbox/core";
import type { CliStatusProbe } from "../../../clis/status.ts";
import type { DaemonConfig } from "../../../config.ts";
import type { DaemonDb } from "../../../db/database.ts";
import type { DaemonEventBus } from "../../../events.ts";
import type { LlmOAuth } from "../../../credentials/llm-oauth.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { Poller } from "../../../jobs/poller.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { createProfileHandlers } from "../../app/handlers/profiles.ts";
import { createOrchestrationHandlers } from "./orchestration.ts";
import { createPollJobHandlers } from "./poll-jobs.ts";
import { createAgentIntegrationHandlers } from "./integrations.ts";
import { createProfileValidationHandlers } from "./profile.ts";
import { createProxyHandlers } from "./proxy.ts";
import { createReminderHandlers } from "./reminders.ts";
import { createSecretCheckHandlers } from "./secrets.ts";

export interface InternalHandlerDeps {
  config: DaemonConfig;
  db: DaemonDb;
  events: DaemonEventBus;
  scheduler: Scheduler;
  integrations: IntegrationRegistry;
  cliStatus: CliStatusProbe;
  registry: ProfileRegistry;
  secrets: SecretStore;
  llmOAuth: LlmOAuth;
  oauth: OAuthStore;
  turns: TurnRunner;
  poller: Poller;
  reminders: ReminderStore;
}

export function createInternalHandlers(deps: InternalHandlerDeps): InternalApiHandlers {
  return {
    resolveRun: (token) => deps.turns.resolveRun(token),
    secrets: createSecretCheckHandlers(deps),
    profile: createProfileValidationHandlers(deps),
    integrations: createAgentIntegrationHandlers(deps),
    pollJobs: createPollJobHandlers(deps),
    reminders: createReminderHandlers(deps),
    orchestration: createOrchestrationHandlers({
      ...deps,
      sessions: deps.db.sessions,
      records: deps.db.profiles,
      profiles: createProfileHandlers({
        ...deps,
        sessions: deps.db.sessions,
        records: deps.db.profiles,
      }),
    }),
    proxy: createProxyHandlers(deps),
  };
}
