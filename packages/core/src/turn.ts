import { z } from "zod";
import { MAX_ATTACHMENTS_PER_MESSAGE, turnAttachmentSchema } from "./attachments.ts";
import { botIdSchema, runIdSchema, secretKeySchema, sessionIdSchema } from "./ids.ts";
import { integrationRefSchema } from "./integration.ts";
import { llmProviderSchema, turnModelAuthSchema } from "./llm-auth.ts";
import { pollOutcomeStatusSchema } from "./poll.ts";
import { channelProviderSchema } from "./channel.ts";
import { modelSelectionSchema, timezoneSchema } from "./bot.ts";

const runFinishedOutcomeSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("completed"), finalText: z.string().nullable() }),
  z.object({ status: z.literal("failed"), errorMessage: z.string() }),
  z.object({ status: z.literal("aborted") }),
]);
export type RunFinishedOutcome = z.infer<typeof runFinishedOutcomeSchema>;

export const turnSurfaceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("app") }),
  z.object({
    kind: z.literal("channel"),
    provider: channelProviderSchema,
    peerName: z.string().min(1),
  }),
]);
export type TurnSurface = z.infer<typeof turnSurfaceSchema>;

export const turnTriggerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    text: z.string(),
    attachments: z.array(turnAttachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE),
  }),
  z.object({
    kind: z.literal("cron"),
    job: z.string(),
    prompt: z.string(),
  }),
  z.object({
    kind: z.literal("webhook"),
    hook: z.string(),
    prompt: z.string(),
    payload: z.unknown(),
  }),
  z.object({
    kind: z.literal("poll"),
    job: z.string(),
    prompt: z.string(),
    status: pollOutcomeStatusSchema,
    output: z.string(),
  }),
  z.object({
    kind: z.literal("reminder"),
    name: z.string(),
    prompt: z.string(),
  }),
  z.object({
    kind: z.literal("agent"),
    fromBotId: botIdSchema,
    fromSessionId: sessionIdSchema,
    text: z.string(),
  }),
  z.object({
    kind: z.literal("channel"),
    provider: channelProviderSchema,
    peerName: z.string().min(1),
    text: z.string(),
    attachments: z.array(turnAttachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE),
  }),
  z.object({
    kind: z.literal("run_finished"),
    botId: botIdSchema,
    sessionId: sessionIdSchema,
    sessionTitle: z.string(),
    runId: runIdSchema,
    outcome: runFinishedOutcomeSchema,
  }),
]);
export type TurnTrigger = z.infer<typeof turnTriggerSchema>;

const CURRENT_TIME_LINE = /^Current time: [^\n]*\n\n/;

export function formatCurrentTime(now: Date, timeZone: string): string {
  const formatted = new Intl.DateTimeFormat("en-US", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone,
  }).format(now);

  return `Current time: ${formatted} (${timeZone})`;
}

export function stripCurrentTime(prompt: string): string {
  return prompt.replace(CURRENT_TIME_LINE, "");
}

export const sessionLeafSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("root") }),
  z.object({ kind: z.literal("entry"), entryId: z.string().min(1) }),
]);
export type SessionLeaf = z.infer<typeof sessionLeafSchema>;

export const turnInputSchema = z.object({
  runId: runIdSchema,
  runToken: z.string().min(32),
  botId: botIdSchema,
  botName: z.string(),
  botDescription: z.string(),
  sessionId: sessionIdSchema,
  integrationsDir: z.string().min(1),
  enabledIntegrations: z.array(integrationRefSchema),
  botDir: z.string().min(1),
  sessionFile: z.string().min(1),
  socketPath: z.string().min(1),
  model: modelSelectionSchema,
  modelAuth: turnModelAuthSchema,
  trigger: turnTriggerSchema,
  surface: turnSurfaceSchema,
  leaf: sessionLeafSchema.nullable(),
  timezone: timezoneSchema,
});
export type TurnInput = z.infer<typeof turnInputSchema>;

export const moduleIssueSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("load_error"),
    moduleId: z.string().min(1),
    error: z.string().min(1),
  }),
  z.object({
    kind: z.literal("missing_secrets"),
    moduleId: z.string().min(1),
    missingSecrets: z.array(secretKeySchema).min(1),
  }),
]);
export type ModuleIssue = z.infer<typeof moduleIssueSchema>;

export const turnStreamEventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text_delta"),
    delta: z.string(),
  }),
  z.object({
    kind: z.literal("thinking_delta"),
    delta: z.string(),
  }),
  z.object({
    kind: z.literal("tool_start"),
    toolCallId: z.string(),
    toolName: z.string(),
    args: z.unknown(),
  }),
  z.object({
    kind: z.literal("tool_update"),
    toolCallId: z.string(),
    toolName: z.string(),
    partialResult: z.unknown(),
  }),
  z.object({
    kind: z.literal("tool_end"),
    toolCallId: z.string(),
    toolName: z.string(),
    result: z.unknown(),
    isError: z.boolean(),
    durationMs: z.number().optional(),
  }),
  z.object({
    kind: z.literal("message_end"),
    message: z.unknown(),
  }),
  z.object({
    kind: z.literal("turn_end"),
    finalText: z.string().nullable(),
  }),
  z.object({
    kind: z.literal("turn_error"),
    message: z.string(),
    provider: llmProviderSchema.optional(),
    modelId: z.string().optional(),
  }),
  z.object({
    kind: z.literal("module_issues"),
    issues: z.array(moduleIssueSchema),
  }),
]);
export type TurnStreamEvent = z.infer<typeof turnStreamEventSchema>;
