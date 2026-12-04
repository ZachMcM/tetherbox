import { z } from "zod";
import { MAX_ATTACHMENTS_PER_MESSAGE, turnAttachmentSchema } from "./attachments.ts";
import { profileIdSchema, runIdSchema, sessionIdSchema } from "./ids.ts";
import { integrationRefSchema } from "./integration.ts";
import { turnModelAuthSchema } from "./llm-auth.ts";
import { pollOutcomeStatusSchema } from "./poll.ts";
import { modelSelectionSchema, timezoneSchema } from "./profile.ts";

export const turnTriggerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    text: z.string(),
    attachments: z.array(turnAttachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE),
  }),
  z.object({ kind: z.literal("welcome") }),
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
    fromProfileId: profileIdSchema,
    fromSessionId: sessionIdSchema,
    text: z.string(),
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
  profileId: profileIdSchema,
  profileName: z.string(),
  profileDescription: z.string(),
  sessionId: sessionIdSchema,
  integrationsDir: z.string().min(1),
  enabledIntegrations: z.array(integrationRefSchema),
  profileDir: z.string().min(1),
  sessionFile: z.string().min(1),
  socketPath: z.string().min(1),
  model: modelSelectionSchema,
  modelAuth: turnModelAuthSchema,
  trigger: turnTriggerSchema,
  leaf: sessionLeafSchema.nullable(),
  timezone: timezoneSchema,
});
export type TurnInput = z.infer<typeof turnInputSchema>;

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
]);
export type TurnStreamEvent = z.infer<typeof turnStreamEventSchema>;
