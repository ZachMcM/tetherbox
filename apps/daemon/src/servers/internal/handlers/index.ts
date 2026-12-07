import type { InternalApiHandlers, BotHandlers } from "@tetherbox/core";
import type { CliStatusProbe } from "../../../clis/status.ts";
import type { DaemonConfig } from "../../../config.ts";
import type { DaemonDb } from "../../../db/database.ts";
import type { LlmOAuth } from "../../../credentials/llm-oauth.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { Poller } from "../../../jobs/poller.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import type { IntegrationRegistry } from "../../../bots/integrations.ts";
import type { BotRegistry } from "../../../bots/registry.ts";
import type { McpElicitationStore } from "../../../sessions/elicitations.ts";
import type { RunNotifications } from "../../../sessions/run-notifications.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { createElicitationHandlers } from "./elicitations.ts";
import { createOrchestrationHandlers } from "./orchestration.ts";
import { createPollJobHandlers } from "./poll-jobs.ts";
import { createAgentIntegrationHandlers } from "./integrations.ts";
import { createBotValidationHandlers } from "./bot.ts";
import { createProxyHandlers } from "./proxy.ts";
import { createReminderHandlers } from "./reminders.ts";
import { createSecretCheckHandlers } from "./secrets.ts";

export interface InternalHandlerDeps {
  config: DaemonConfig;
  db: DaemonDb;
  integrations: IntegrationRegistry;
  cliStatus: CliStatusProbe;
  registry: BotRegistry;
  secrets: SecretStore;
  llmOAuth: LlmOAuth;
  oauth: OAuthStore;
  elicitations: McpElicitationStore;
  turns: TurnRunner;
  notifications: RunNotifications;
  poller: Poller;
  reminders: ReminderStore;
  bots: BotHandlers;
}

export function createInternalHandlers(deps: InternalHandlerDeps): InternalApiHandlers {
  return {
    resolveRun: (token) => deps.turns.resolveRun(token),
    secrets: createSecretCheckHandlers(deps),
    bot: createBotValidationHandlers(deps),
    elicitations: createElicitationHandlers(deps),
    integrations: createAgentIntegrationHandlers(deps),
    pollJobs: createPollJobHandlers(deps),
    reminders: createReminderHandlers(deps),
    orchestration: createOrchestrationHandlers({
      ...deps,
      sessions: deps.db.sessions,
      runs: deps.db.runs,
      records: deps.db.bots,
    }),
    proxy: createProxyHandlers(deps),
  };
}
