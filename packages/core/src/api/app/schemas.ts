import { z } from "zod";
import {
  attachmentIdSchema,
  botIdSchema,
  type EntryName,
  type BotId,
  type SessionId,
} from "../../ids.ts";
import { MAX_ATTACHMENTS_PER_MESSAGE, uploadedAttachmentSchema } from "../../attachments.ts";
import type { CliInstallJobState } from "../../cli.ts";
import type { LlmAuthKind, LlmProvider } from "../../llm-auth.ts";
import type { RegisteredPollJob } from "../../poll.ts";
import { sessionLeafSchema } from "../../turn.ts";
import {
  buddySchema,
  modelSelectionSchema,
  timezoneSchema,
  type ModelEffort,
  type CronJob,
  type BotIssue,
  type Webhook,
} from "../../bot.ts";
import type {
  Integration,
  IntegrationConfig,
  IntegrationKey,
  McpStarter,
} from "../../integration.ts";
import type { McpServer } from "../../mcp.ts";
import type { McpElicitationPolicy } from "../../mcp-elicitation.ts";
import type { ScheduledReminder } from "../../reminder.ts";
import { secretBindingSchema } from "../../secrets.ts";

export const BOT_DESCRIPTION_MAX_LENGTH = 2000;
const botDescriptionSchema = z.string().trim().max(BOT_DESCRIPTION_MAX_LENGTH);

export const createBotInputSchema = z.object({
  id: botIdSchema,
  name: z.string().trim().min(1),
  description: botDescriptionSchema.optional(),
  model: modelSelectionSchema.optional(),
  buddy: buddySchema.optional(),
});
export type CreateBotInput = z.infer<typeof createBotInputSchema>;

export const updateBotInputSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: botDescriptionSchema.optional(),
  model: modelSelectionSchema.nullable().optional(),
  buddy: buddySchema.optional(),
});
export type UpdateBotInput = z.infer<typeof updateBotInputSchema>;

export const createSessionInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  prompt: z.string().trim().min(1).optional(),
  model: modelSelectionSchema.optional(),
});
export type CreateSessionInput = z.infer<typeof createSessionInputSchema>;

export const sendSessionMessageInputSchema = z
  .object({
    text: z.string().trim().default(""),
    attachmentIds: z.array(attachmentIdSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).default([]),
    model: modelSelectionSchema.optional(),
    leaf: sessionLeafSchema.optional(),
    dedupeKey: z.string().trim().min(1).max(200).optional(),
  })
  .refine((input) => input.text.length > 0 || input.attachmentIds.length > 0, {
    message: "Message must include text or at least one attachment",
  });
export type SendSessionMessageInput = z.infer<typeof sendSessionMessageInputSchema>;

export const rewindSessionInputSchema = z.object({
  leaf: sessionLeafSchema,
});
export type RewindSessionInput = z.infer<typeof rewindSessionInputSchema>;

export const uploadSessionAttachmentsResponseSchema = z.object({
  attachments: z.array(uploadedAttachmentSchema),
});
export type UploadSessionAttachmentsResponse = z.infer<
  typeof uploadSessionAttachmentsResponseSchema
>;

export const updateSessionInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  markRead: z.boolean().optional(),
  model: modelSelectionSchema.nullable().optional(),
  archived: z.boolean().optional(),
});
export type UpdateSessionInput = z.infer<typeof updateSessionInputSchema>;

export const onboardingStateSchema = z.discriminatedUnion("step", [
  z.object({
    step: z.enum(["providers", "model", "bot"]),
    botId: botIdSchema.nullable(),
  }),
  z.object({ step: z.literal("completed") }),
]);
export type OnboardingState = z.infer<typeof onboardingStateSchema>;

export const initialOnboardingState: OnboardingState = { step: "providers", botId: null };

export const telemetryDisabledReasonSchema = z.enum(["env", "unconfigured"]);
export type TelemetryDisabledReason = z.infer<typeof telemetryDisabledReasonSchema>;

export const DEFAULT_MAX_CONCURRENT_TURNS = 3;
export const MAX_CONCURRENT_TURNS_LIMIT = 10;
export const maxConcurrentTurnsSchema = z.number().int().min(1).max(MAX_CONCURRENT_TURNS_LIMIT);

export const appSettingsSchema = z.object({
  defaultModel: modelSelectionSchema.nullable(),
  onboarding: onboardingStateSchema,
  timezone: timezoneSchema.nullable(),
  telemetryEnabled: z.boolean(),
  maxConcurrentTurns: maxConcurrentTurnsSchema,
  telemetryDisabledReason: telemetryDisabledReasonSchema.nullable(),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

export const updateAppSettingsInputSchema = z.object({
  defaultModel: modelSelectionSchema.nullable().optional(),
  onboarding: onboardingStateSchema.optional(),
  timezone: timezoneSchema.optional(),
  telemetryEnabled: z.boolean().optional(),
  maxConcurrentTurns: maxConcurrentTurnsSchema.optional(),
});
export type UpdateAppSettingsInput = z.infer<typeof updateAppSettingsInputSchema>;

export const setVmSecretInputSchema = z.object({
  value: z.string().trim().min(1),
  binding: secretBindingSchema,
});
export type SetVmSecretInput = z.infer<typeof setVmSecretInputSchema>;

export const llmOAuthRespondInputSchema = z.object({
  value: z.string(),
});
export type LlmOAuthRespondInput = z.infer<typeof llmOAuthRespondInputSchema>;

export const cliAuthRespondInputSchema = z.object({
  value: z.string(),
});
export type CliAuthRespondInput = z.infer<typeof cliAuthRespondInputSchema>;

export const integrationConfigInputSchema = z.object({
  config: z.record(z.string(), z.string()),
});
export type IntegrationConfigInput = z.infer<typeof integrationConfigInputSchema>;

export type IntegrationConnectionCheckResult = { ok: true } | { ok: false; error: string };

export interface BotCronSummary {
  name: EntryName;
  job: CronJob;
}

export interface BotWebhookSummary {
  name: EntryName;
  webhook: Webhook;
}

export const botRecordSchema = z.object({
  name: z.string(),
  description: z.string(),
  buddy: buddySchema,
  model: modelSelectionSchema.nullable(),
});
export type BotRecord = z.infer<typeof botRecordSchema>;

export interface BotSummary extends BotRecord {
  id: BotId;
  integrationCount: number;
  cronCount: number;
  webhookCount: number;
  pollJobCount: number;
  reminderCount: number;
}

export interface BotDetail extends BotRecord {
  id: BotId;
  cron: BotCronSummary[];
  webhooks: BotWebhookSummary[];
  pollJobs: RegisteredPollJob[];
  reminders: ScheduledReminder[];
  issues: BotIssue[];
  enabledIntegrations: IntegrationKey[];
}

export type IntegrationSummary = Omit<Integration, "cli" | "connectionCheck"> & {
  cli?: { binary: string; hasAuth: boolean };
  hasConnectionCheck: boolean;
};

export type StarterSummary = IntegrationSummary | McpStarter;

export type IntegrationCliStatus =
  | { kind: "missing" }
  | {
      kind: "installed";
      auth: "none" | "authenticated" | "unauthenticated" | "unknown";
    }
  | { kind: "error"; message: string };

export interface IntegrationCliStatusEntry {
  integrationId: string;
  name: string;
  binary: string;
  hasInstall: boolean;
  installDescription?: string;
  hasAuth: boolean;
  installed: boolean;
  status: IntegrationCliStatus;
  installJob: CliInstallJobState | null;
}

export interface LlmProviderStatus {
  provider: LlmProvider;
  supportedAuth: readonly LlmAuthKind[];
  hasApiKey: boolean;
  oauthLabel?: string;
  oauthExpires?: string;
}

export interface ModelEffortOption {
  level: ModelEffort;
  label: string;
}

export interface LlmModelOption {
  provider: LlmProvider;
  auth: LlmAuthKind;
  id: string;
  name: string;
  reasoning: boolean;
  contextWindow: number;
  effortOptions: ModelEffortOption[];
  favorite: boolean;
}

export type LlmOAuthFlowEvent =
  | { kind: "auth_url"; url: string; instructions?: string }
  | { kind: "device_code"; verificationUri: string; userCode: string }
  | { kind: "info"; message: string; links?: { label?: string; url: string }[] }
  | { kind: "progress"; message: string };

export type LlmOAuthFlowPrompt =
  | {
      kind: "text";
      message: string;
      placeholder?: string;
    }
  | {
      kind: "select";
      message: string;
      options: { id: string; label: string; description?: string }[];
    };

interface LlmOAuthFlowBase {
  id: string;
  provider: LlmProvider;
  events: LlmOAuthFlowEvent[];
}

export type LlmOAuthFlowState =
  | (LlmOAuthFlowBase & { status: "pending" | "completed"; prompt: null; error: null })
  | (LlmOAuthFlowBase & { status: "waiting_input"; prompt: LlmOAuthFlowPrompt; error: null })
  | (LlmOAuthFlowBase & { status: "failed" | "cancelled"; prompt: null; error: string });

export type InstalledIntegration =
  | { kind: Integration["kind"]; integration: IntegrationSummary; enabledBotIds: BotId[] }
  | {
      kind: "mcp";
      name: EntryName;
      server: McpServer;
      elicitationPolicy: McpElicitationPolicy;
      enabledBotIds: BotId[];
    };

export interface IntegrationsResponse {
  integrations: InstalledIntegration[];
  config: IntegrationConfig;
  issues: BotIssue[];
}

export interface SessionSearchMatch {
  sessionId: SessionId;
  snippet: string;
}
