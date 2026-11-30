import { z } from "zod";
import { browserLoginUrlSchema, browserViewportSchema } from "../../browser.ts";
import {
  attachmentIdSchema,
  entryNameSchema,
  profileIdSchema,
  secretKeySchema,
  type BrowserSignInId,
  type EntryName,
  type ProfileId,
} from "../../ids.ts";
import { MAX_ATTACHMENTS_PER_MESSAGE, uploadedAttachmentSchema } from "../../attachments.ts";
import type { CliInstallJobState } from "../../cli.ts";
import type { LlmAuthKind, LlmProvider } from "../../llm-auth.ts";
import { oauthScopeModeSchema, type OAuthPreset, type OAuthProviderConfig } from "../../oauth.ts";
import type { RegisteredPollJob } from "../../poll.ts";
import { sessionLeafSchema } from "../../turn.ts";
import {
  buddySchema,
  modelSelectionSchema,
  timezoneSchema,
  profileConfigSchema,
  type Buddy,
  type ModelEffort,
  type ModelSelection,
  integrationConfigSchema,
  type CronJob,
  type ProfileConfig,
  type ProfileIssue,
  type Webhook,
} from "../../profile.ts";
import type { Integration, IntegrationKind, McpStarter } from "../../integration.ts";
import { mcpServerSchema, type McpServer } from "../../mcp.ts";
import type { ScheduledReminder } from "../../reminder.ts";
import { profileSecretBindingSchema, vmSecretBindingSchema } from "../../secrets.ts";

export const profileMcpServerInputSchema = z.object({
  name: entryNameSchema,
  server: mcpServerSchema,
});

export const createProfileInputSchema = profileConfigSchema.extend({
  id: profileIdSchema,
  name: z.string().trim().min(1),
  model: modelSelectionSchema.optional(),
  buddy: buddySchema.optional(),
  starters: z.array(z.string().min(1)).default([]),
  mcpServers: z.array(profileMcpServerInputSchema).default([]),
});
export type CreateProfileInput = z.infer<typeof createProfileInputSchema>;

export const updateProfileInputSchema = z.object({
  name: z.string().trim().min(1).optional(),
  model: modelSelectionSchema.nullable().optional(),
  buddy: buddySchema.optional(),
  integrationConfig: integrationConfigSchema.optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;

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
  archived: z.boolean().optional(),
});
export type UpdateSessionInput = z.infer<typeof updateSessionInputSchema>;

export const onboardingStateSchema = z.discriminatedUnion("step", [
  z.object({
    step: z.enum(["providers", "model", "profile"]),
    profileId: profileIdSchema.nullable(),
  }),
  z.object({ step: z.literal("integrations"), profileId: profileIdSchema }),
  z.object({ step: z.literal("completed") }),
]);
export type OnboardingState = z.infer<typeof onboardingStateSchema>;

export const initialOnboardingState: OnboardingState = { step: "providers", profileId: null };

export const appSettingsSchema = z.object({
  defaultModel: modelSelectionSchema.nullable(),
  onboarding: onboardingStateSchema,
  timezone: timezoneSchema.nullable(),
});
export type AppSettings = z.infer<typeof appSettingsSchema>;

export const updateAppSettingsInputSchema = z.object({
  defaultModel: modelSelectionSchema.nullable().optional(),
  onboarding: onboardingStateSchema.optional(),
  timezone: timezoneSchema.optional(),
});
export type UpdateAppSettingsInput = z.infer<typeof updateAppSettingsInputSchema>;

export const setVmSecretInputSchema = z.object({
  value: z.string().trim().min(1),
  binding: vmSecretBindingSchema,
});
export type SetVmSecretInput = z.infer<typeof setVmSecretInputSchema>;

export const setProfileSecretInputSchema = z.object({
  value: z.string().trim().min(1),
  binding: profileSecretBindingSchema,
});
export type SetProfileSecretInput = z.infer<typeof setProfileSecretInputSchema>;

export const startPresetOAuthInputSchema = z.object({
  scopeMode: oauthScopeModeSchema.optional(),
});
export type StartPresetOAuthInput = z.infer<typeof startPresetOAuthInputSchema>;

export const llmOAuthRespondInputSchema = z.object({
  value: z.string(),
});
export type LlmOAuthRespondInput = z.infer<typeof llmOAuthRespondInputSchema>;

export const cliAuthRespondInputSchema = z.object({
  value: z.string(),
});
export type CliAuthRespondInput = z.infer<typeof cliAuthRespondInputSchema>;

export const startBrowserSignInInputSchema = z.object({
  url: browserLoginUrlSchema,
  viewport: browserViewportSchema,
});
export type StartBrowserSignInInput = z.infer<typeof startBrowserSignInInputSchema>;

export interface BrowserSignIn {
  id: BrowserSignInId;
}

export const checkIntegrationConnectionInputSchema = z.object({
  config: z.record(z.string(), z.string()),
});
export type CheckIntegrationConnectionInput = z.infer<typeof checkIntegrationConnectionInputSchema>;

export type IntegrationConnectionCheckResult = { ok: true } | { ok: false; error: string };

export interface ProfileCronSummary {
  name: EntryName;
  job: CronJob;
}

export interface ProfileWebhookSummary {
  name: EntryName;
  webhook: Webhook;
}

export interface ProfileRecord {
  name: string;
  buddy: Buddy;
  model: ModelSelection | null;
}

export interface ProfileSummary extends ProfileRecord {
  id: ProfileId;
  config: ProfileConfig;
  integrationCount: number;
  cronCount: number;
  webhookCount: number;
  pollJobCount: number;
  reminderCount: number;
}

export interface ProfileDetail extends ProfileRecord {
  id: ProfileId;
  config: ProfileConfig;
  cron: ProfileCronSummary[];
  webhooks: ProfileWebhookSummary[];
  pollJobs: RegisteredPollJob[];
  reminders: ScheduledReminder[];
  issues: ProfileIssue[];
  integrations: IntegrationSummary[];
  mcpServers: ProfileMcpServerSummary[];
}

export interface ProfileMcpServerSummary {
  name: EntryName;
  server: McpServer;
}

export type IntegrationSummary = Omit<Integration, "cli" | "connectionCheck"> & {
  cli?: { binary: string; hasAuth: boolean };
  hasConnectionCheck: boolean;
};

export type StarterSummary = IntegrationSummary | McpStarter;

export interface IntegrationRef {
  kind: IntegrationKind;
  name: string;
}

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
  enabledInAnyProfile: boolean;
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

export type OAuthPresetSummary = Pick<
  OAuthPreset,
  "id" | "provider" | "label" | "secretKey" | "domains" | "defaultScopeMode"
> &
  Pick<OAuthProviderConfig, "clientIdSecretKey" | "clientSecretSecretKey"> & {
    hasClientCredentials: boolean;
  };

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

export const credentialRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("secret"), key: secretKeySchema }),
  z.object({ kind: z.literal("oauth"), key: secretKeySchema }),
  z.object({ kind: z.literal("cli"), integrationId: z.string().min(1) }),
]);
export type CredentialRef = z.infer<typeof credentialRefSchema>;

export const copyCredentialInputSchema = z.object({
  from: profileIdSchema,
  credential: credentialRefSchema,
});
export type CopyCredentialInput = z.infer<typeof copyCredentialInputSchema>;
