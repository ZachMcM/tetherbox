import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  resolveActiveBranch,
  stripCurrentTime,
  transcriptEntrySchema,
  type BotId,
  type SessionDigestMessage,
  type SessionId,
  type SessionLeaf,
  type TranscriptEntry,
} from "@tetherbox/core";
import { z } from "zod";
import { isMissing, MAX_TRANSCRIPT_BYTES, readContainedUtf8 } from "../file-store.ts";

export function sessionTranscriptPath(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
): string {
  return join(sessionsDir, botId, `${sessionId}.jsonl`);
}

export async function readSessionTranscript(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
): Promise<TranscriptEntry[]> {
  let raw: string;

  try {
    raw = await readContainedUtf8(
      sessionsDir,
      sessionTranscriptPath(sessionsDir, botId, sessionId),
      { maxBytes: MAX_TRANSCRIPT_BYTES },
    );
  } catch (error) {
    if (isMissing(error)) {
      return [];
    }

    throw error;
  }

  const entries: TranscriptEntry[] = [];

  for (const line of raw.split("\n")) {
    const trimmed = line.trim();

    if (trimmed === "") {
      continue;
    }

    try {
      const parsed = transcriptEntrySchema.safeParse(JSON.parse(trimmed));

      if (parsed.success) {
        entries.push(parsed.data);
      }
    } catch {
      // Skip partial or malformed trailing lines while a run is mid-write.
    }
  }

  return entries;
}

export async function removeSessionTranscript(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
): Promise<void> {
  await rm(sessionTranscriptPath(sessionsDir, botId, sessionId), { force: true });
}

const digestMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.union([
    z.string(),
    z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
  ]),
});

function contentText(content: z.infer<typeof digestMessageSchema>["content"]): string {
  if (typeof content === "string") {
    return content;
  }

  return content
    .flatMap((part) => (part.type === "text" && part.text !== undefined ? [part.text] : []))
    .join("\n");
}

export function recentBranchMessages(
  entries: readonly TranscriptEntry[],
  leaf: SessionLeaf | null,
  limit: number,
): SessionDigestMessage[] {
  return branchMessages(entries, leaf).slice(-limit);
}

export function branchMessages(
  entries: readonly TranscriptEntry[],
  leaf: SessionLeaf | null,
): SessionDigestMessage[] {
  const messages: SessionDigestMessage[] = [];

  for (const { entry } of resolveActiveBranch(entries, leaf)) {
    if (entry.type !== "message") {
      continue;
    }

    const parsed = digestMessageSchema.safeParse(entry.message);

    if (!parsed.success) {
      continue;
    }

    const { role, content } = parsed.data;
    const raw = contentText(content);
    const text = (role === "user" ? stripCurrentTime(raw) : raw).trim();

    if (text !== "") {
      messages.push({ role, text, timestamp: entry.timestamp ?? null });
    }
  }

  return messages;
}
