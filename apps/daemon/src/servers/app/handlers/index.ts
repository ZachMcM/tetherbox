import type { AppApiHandlers, BotHandlers } from "@tetherbox/core";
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
import type { BotRegistry } from "../../../bots/registry.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { CliCatalog } from "../../../clis/cli-catalog.ts";
import type { McpElicitationStore } from "../../../sessions/elicitations.ts";
import type { ChannelManager } from "../../../channels/manager.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import type { IntegrationRegistry } from "../../../bots/integrations.ts";
import { createIntegrationHandlers } from "./integrations.ts";
import { createCliHandlers } from "./clis.ts";
import { createLlmHandlers } from "./llm.ts";
import { createOAuthHandlers } from "./oauth.ts";
import { createSecretHandlers } from "./secrets.ts";
import { createSessionHandlers } from "./sessions.ts";
import { createSettingsHandlers } from "./settings.ts";
import { createStarterHandlers } from "./starters.ts";

export interface AppHandlerDeps {
  config: DaemonConfig;
  integrations: IntegrationRegistry;
  db: DaemonDb;
  events: DaemonEventBus;
  registry: BotRegistry;
  scheduler: Scheduler;
  poller: Poller;
  reminders: ReminderStore;
  elicitations: McpElicitationStore;
  turns: TurnRunner;
  secrets: SecretStore;
  llmOAuth: LlmOAuth;
  llmWebAuth: LlmWebAuthManager;
  oauth: OAuthStore;
  cliStatus: CliStatusProbe;
  cliInstalls: CliInstallJobs;
  cliAuthFlows: CliAuthFlows;
  agentRunner: AgentProcessRunner;
  clis: CliCatalog;
  bots: BotHandlers;
  channels: ChannelManager;
}

export function createAppHandlers(deps: AppHandlerDeps): AppApiHandlers {
  const { db } = deps;

  return {
    settings: createSettingsHandlers({ ...deps, settings: db.settings }),
    bots: deps.bots,
    integrations: createIntegrationHandlers({
      ...deps,
      botIntegrations: db.botIntegrations,
      mcpPolicies: db.mcpPolicies,
    }),
    starters: createStarterHandlers(deps),
    clis: createCliHandlers(deps),
    sessions: createSessionHandlers({ ...deps, sessions: db.sessions }),
    secrets: createSecretHandlers(deps),
    llm: createLlmHandlers({ ...deps, favoriteModels: db.favoriteModels }),
    oauth: createOAuthHandlers(deps),
    channels: deps.channels.handlers(),
  };
}
