import { z } from "zod";
import { attachmentIdSchema, profileIdSchema, runIdSchema, sessionIdSchema } from "./ids.ts";
import { turnModelAuthSchema } from "./llm-auth.ts";
import { pollOutcomeStatusSchema } from "./poll.ts";
import { modelSelectionSchema } from "./profile.ts";

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;

export const uploadedAttachmentSchema = z.object({
  id: attachmentIdSchema,
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(255),
  size: z.int().nonnegative().max(MAX_ATTACHMENT_BYTES),
});
export type UploadedAttachment = z.infer<typeof uploadedAttachmentSchema>;

export const turnAttachmentSchema = uploadedAttachmentSchema.extend({
  path: z.string().min(1),
});
export type TurnAttachment = z.infer<typeof turnAttachmentSchema>;

export const turnTriggerSchema = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("user"),
      text: z.string(),
      attachments: z.array(turnAttachmentSchema).max(MAX_ATTACHMENTS_PER_MESSAGE).optional(),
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
  ])
  .superRefine((trigger, ctx) => {
    if (
      trigger.kind === "user" &&
      trigger.text.trim().length === 0 &&
      (trigger.attachments?.length ?? 0) === 0
    ) {
      ctx.addIssue({
        code: "custom",
        message: "User trigger must include text or at least one attachment",
        path: ["text"],
      });
    }
  });
export type TurnTrigger = z.infer<typeof turnTriggerSchema>;

export const turnInputSchema = z.object({
  runId: runIdSchema,
  runToken: z.string().min(32),
  profileId: profileIdSchema,
  sessionId: sessionIdSchema,
  profileDir: z.string().min(1),
  sessionFile: z.string().min(1),
  socketPath: z.string().min(1),
  model: modelSelectionSchema,
  modelAuth: turnModelAuthSchema,
  trigger: turnTriggerSchema,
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
