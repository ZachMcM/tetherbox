import { z } from "zod";
import { cliAuthFlowStateSchema, cliInstallJobStateSchema } from "./cli.ts";
import { botIdSchema, runIdSchema, sessionIdSchema, type SessionId } from "./ids.ts";
import { pendingMcpElicitationSchema } from "./mcp-elicitation.ts";
import { modelSelectionSchema } from "./bot.ts";
import { runErrorSchema } from "./run-error.ts";
import {
  sessionLeafSchema,
  turnStreamEventSchema,
  turnTriggerSchema,
  type SessionLeaf,
} from "./turn.ts";

export const sessionTriggerKindSchema = z.enum(["user", "cron", "webhook", "agent"]);
export type SessionTriggerKind = z.infer<typeof sessionTriggerKindSchema>;

export const sessionStatusSchema = z.enum(["idle", "running", "error"]);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

export const sessionRecordSchema = z.object({
  id: sessionIdSchema,
  botId: botIdSchema,
  title: z.string().min(1),
  triggerKind: sessionTriggerKindSchema,
  status: sessionStatusSchema,
  model: modelSelectionSchema.nullable(),
  leaf: sessionLeafSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  lastReadAt: z.iso.datetime().nullable(),
  unreadAlert: z.boolean(),
  errorMessage: z.string().nullable(),
  error: runErrorSchema.nullable(),
  archivedAt: z.iso.datetime().nullable(),
});
export type SessionRecord = z.infer<typeof sessionRecordSchema>;

export const SESSION_SEARCH_QUERY_MAX_LENGTH = 200;

export interface SessionSearchMatch {
  sessionId: SessionId;
  snippet: string;
}

export const transcriptEntrySchema = z.looseObject({
  type: z.string(),
  id: z.string().optional(),
  parentId: z.string().nullable().optional(),
  timestamp: z.string().optional(),
});
export type TranscriptEntry = z.infer<typeof transcriptEntrySchema>;

interface IndexedTranscriptEntry {
  entry: TranscriptEntry;
  index: number;
}

export function resolveActiveBranch(
  entries: readonly TranscriptEntry[],
  leaf: SessionLeaf | null,
): IndexedTranscriptEntry[] {
  if (leaf?.kind === "root") {
    return [];
  }

  const byId = new Map<string, IndexedTranscriptEntry>();

  entries.forEach((entry, index) => {
    if (entry.type !== "session" && entry.id !== undefined) {
      byId.set(entry.id, { entry, index });
    }
  });

  const path: IndexedTranscriptEntry[] = [];
  let id: string | null | undefined =
    leaf?.kind === "entry" && byId.has(leaf.entryId) ? leaf.entryId : entries.at(-1)?.id;

  const visited = new Set<string>();

  while (typeof id === "string" && !visited.has(id)) {
    const node = byId.get(id);

    if (node === undefined) {
      break;
    }

    visited.add(id);
    path.push(node);
    id = node.entry.parentId;
  }

  return path.toReversed();
}

export const daemonEventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("session_updated"),
    session: sessionRecordSchema,
  }),
  z.object({
    kind: z.literal("session_deleted"),
    botId: botIdSchema,
    sessionId: sessionIdSchema,
  }),
  z.object({
    kind: z.literal("turn_started"),
    botId: botIdSchema,
    sessionId: sessionIdSchema,
    runId: runIdSchema,
    trigger: turnTriggerSchema,
    baselineEntryCount: z.int().nonnegative(),
    leaf: sessionLeafSchema.nullable(),
  }),
  z.object({
    kind: z.literal("turn_event"),
    botId: botIdSchema,
    sessionId: sessionIdSchema,
    runId: runIdSchema,
    event: turnStreamEventSchema,
  }),
  z.object({
    kind: z.literal("turn_finished"),
    botId: botIdSchema,
    sessionId: sessionIdSchema,
    runId: runIdSchema,
    status: z.enum(["idle", "error"]),
    errorMessage: z.string().nullable(),
    error: runErrorSchema.nullable(),
  }),
  z.object({
    kind: z.literal("cli_install_updated"),
    job: cliInstallJobStateSchema,
  }),
  z.object({
    kind: z.literal("cli_auth_updated"),
    flow: cliAuthFlowStateSchema,
  }),
  z.object({
    kind: z.literal("mcp_elicitation_requested"),
    elicitation: pendingMcpElicitationSchema,
  }),
  z.object({
    kind: z.literal("mcp_elicitation_resolved"),
    botId: botIdSchema,
    sessionId: sessionIdSchema,
    runId: runIdSchema,
    elicitationId: z.string().min(1),
  }),
]);
export type DaemonEvent = z.infer<typeof daemonEventSchema>;
