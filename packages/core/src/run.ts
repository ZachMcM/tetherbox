import { z } from "zod";
import { runIdSchema, sessionIdSchema } from "./ids.ts";
import { runErrorSchema, type RunError } from "./run-error.ts";

const runBase = {
  id: runIdSchema,
  sessionId: sessionIdSchema,
  requestedAt: z.iso.datetime(),
};

export const runRecordSchema = z.discriminatedUnion("status", [
  z.object({ ...runBase, status: z.literal("queued") }),
  z.object({ ...runBase, status: z.literal("running"), startedAt: z.iso.datetime() }),
  z.object({
    ...runBase,
    status: z.literal("completed"),
    startedAt: z.iso.datetime(),
    completedAt: z.iso.datetime(),
    finalText: z.string().nullable(),
  }),
  z.object({
    ...runBase,
    status: z.literal("failed"),
    startedAt: z.iso.datetime().nullable(),
    completedAt: z.iso.datetime(),
    errorMessage: z.string(),
    error: runErrorSchema.nullable(),
  }),
  z.object({
    ...runBase,
    status: z.literal("aborted"),
    startedAt: z.iso.datetime().nullable(),
    completedAt: z.iso.datetime(),
  }),
]);
export type RunRecord = z.infer<typeof runRecordSchema>;

export type RunOutcome =
  | { status: "completed"; finalText: string | null }
  | { status: "failed"; errorMessage: string; error: RunError | null }
  | { status: "aborted" };
