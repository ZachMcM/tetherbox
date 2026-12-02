import {
  formatAttachmentSize,
  isPromptImageMimeType,
  parseAttachedFiles,
  stripCurrentTime,
  type AttachedFile,
  type AttachmentId,
  type SessionLeaf,
  type TranscriptEntry,
} from "@tetherbox/core/app";
import { sessionAttachmentUrl } from "./api.ts";
import type {
  LiveAssistantBlock,
  LiveToolCall,
  LiveTurnState,
  UserTurnTrigger,
} from "./live/turn-state.ts";

export type DisplayToolBlock = LiveToolCall & { kind: "tool" };
type DisplayThinkingBlock = Extract<LiveAssistantBlock, { kind: "thinking" }> & { id: string };
export type AssistantBlock =
  | Exclude<LiveAssistantBlock, { kind: "thinking" }>
  | DisplayThinkingBlock;

export interface ChatCardState {
  nextUserMessage: string | undefined;
  disabled: boolean;
  onSubmit: (message: string) => Promise<void>;
}

export type DisplayUserAttachment =
  | { kind: "image"; id: AttachmentId; name: string; src: string }
  | { kind: "file"; id: AttachmentId; name: string; sizeLabel: string; href: string };

type TranscriptItem<Block> =
  | {
      kind: "user";
      id: string;
      parentId: string | null;
      text: string;
      attachments: DisplayUserAttachment[];
    }
  | {
      kind: "assistant";
      id: string;
      blocks: Block[];
      streaming?: boolean;
    };

export type DisplayItem = TranscriptItem<AssistantBlock>;

const PI_IMAGE_HINTS = /\n\n(?:\[Image[^\n]*\](?:\n|$))+$/;

interface PersistedToolOutcome {
  result: unknown;
  isError: boolean;
  durationMs?: number;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function extractTextParts(items: readonly unknown[]): string[] {
  const parts: string[] = [];

  for (const item of items) {
    if (isRecord(item) && item.type === "text" && typeof item.text === "string") {
      parts.push(item.text);
    }
  }

  return parts;
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return extractTextParts(content).join("\n");
}

function extractAssistantBlocks(
  content: unknown,
  toolResults: ReadonlyMap<string, PersistedToolOutcome>,
  liveTools: ReadonlyMap<string, LiveToolCall>,
): LiveAssistantBlock[] {
  if (typeof content === "string") {
    return content.trim() === "" ? [] : [{ kind: "text", text: content }];
  }

  if (!Array.isArray(content)) {
    return [];
  }

  const blocks: LiveAssistantBlock[] = [];

  for (const part of content) {
    if (!isRecord(part) || typeof part.type !== "string") {
      continue;
    }

    if (part.type === "thinking" && typeof part.thinking === "string" && part.thinking !== "") {
      blocks.push({ kind: "thinking", text: part.thinking });
    } else if (part.type === "text" && typeof part.text === "string" && part.text !== "") {
      blocks.push({ kind: "text", text: part.text });
    } else if (
      part.type === "toolCall" &&
      typeof part.id === "string" &&
      typeof part.name === "string"
    ) {
      const outcome = toolResults.get(part.id);

      if (outcome !== undefined) {
        blocks.push({
          kind: "tool",
          toolCallId: part.id,
          toolName: part.name,
          args: part.arguments ?? {},
          result: outcome.result,
          status: outcome.isError ? "error" : "done",
          ...(outcome.durationMs !== undefined ? { durationMs: outcome.durationMs } : {}),
        });
      } else {
        const liveTool = liveTools.get(part.id);

        blocks.push({
          kind: "tool",
          toolCallId: part.id,
          toolName: part.name,
          args: part.arguments ?? {},
          ...(liveTool?.result !== undefined ? { result: liveTool.result } : {}),
          status: liveTool?.status ?? "done",
          ...(liveTool?.durationMs !== undefined ? { durationMs: liveTool.durationMs } : {}),
        });
      }
    }
  }

  return blocks;
}

function toDisplayAttachment(file: AttachedFile, sessionId: string): DisplayUserAttachment {
  const url = sessionAttachmentUrl(sessionId, file.id);

  return isPromptImageMimeType(file.mimeType)
    ? { kind: "image", id: file.id, name: file.name, src: url }
    : { kind: "file", id: file.id, name: file.name, sizeLabel: file.sizeLabel, href: url };
}

function extractUserContent(
  content: unknown,
  sessionId: string,
): { text: string; attachments: DisplayUserAttachment[] } {
  const rawText = stripCurrentTime(extractTextContent(content));
  const { text, files } = parseAttachedFiles(rawText.replace(PI_IMAGE_HINTS, ""));

  return files.length === 0
    ? { text: rawText, attachments: [] }
    : { text, attachments: files.map((file) => toDisplayAttachment(file, sessionId)) };
}

function liveTriggerAttachments(
  trigger: UserTurnTrigger,
  sessionId: string,
): DisplayUserAttachment[] {
  return trigger.attachments.map((attachment) =>
    toDisplayAttachment(
      { ...attachment, sizeLabel: formatAttachmentSize(attachment.size) },
      sessionId,
    ),
  );
}

interface IndexedEntry {
  entry: TranscriptEntry;
  index: number;
}

function resolveActiveBranch(
  entries: readonly TranscriptEntry[],
  leaf: SessionLeaf | null,
): IndexedEntry[] {
  if (leaf?.kind === "root") {
    return [];
  }

  const byId = new Map<string, IndexedEntry>();

  entries.forEach((entry, index) => {
    if (entry.type !== "session" && entry.id !== undefined) {
      byId.set(entry.id, { entry, index });
    }
  });

  const path: IndexedEntry[] = [];
  let id: string | null | undefined =
    leaf?.kind === "entry" && byId.has(leaf.entryId) ? leaf.entryId : entries.at(-1)?.id;

  while (typeof id === "string") {
    const node = byId.get(id);

    if (node === undefined) {
      break;
    }

    path.push(node);
    id = node.entry.parentId;
  }

  return path.toReversed();
}

export function leafBefore(parentId: string | null): SessionLeaf {
  return parentId === null ? { kind: "root" } : { kind: "entry", entryId: parentId };
}

export function extractAssistantMarkdown(blocks: readonly AssistantBlock[]): string {
  return blocks
    .filter((block): block is Extract<AssistantBlock, { kind: "text" }> => block.kind === "text")
    .map((block) => block.text)
    .join("\n\n")
    .trim();
}

export function buildDisplayItems(
  entries: readonly TranscriptEntry[],
  liveTurn: LiveTurnState | undefined,
  leaf: SessionLeaf | null,
  sessionId: string,
): DisplayItem[] {
  const activeBranch = resolveActiveBranch(entries, leaf);
  const toolResults = new Map<string, PersistedToolOutcome>();

  for (const { entry } of activeBranch) {
    if (entry.type !== "message" || !isRecord(entry.message)) {
      continue;
    }

    const message = entry.message;

    if (message.role === "toolResult" && typeof message.toolCallId === "string") {
      toolResults.set(message.toolCallId, {
        result: { content: message.content, details: message.details },
        isError: message.isError === true,
        ...(typeof message.durationMs === "number" ? { durationMs: message.durationMs } : {}),
      });
    }
  }

  const liveTools = new Map<string, LiveToolCall>();

  if (liveTurn !== undefined) {
    for (const step of liveTurn.steps) {
      for (const block of step.blocks) {
        if (block.kind === "tool") {
          liveTools.set(block.toolCallId, block);
        }
      }
    }
  }

  const items: TranscriptItem<LiveAssistantBlock>[] = [];
  let persistedUserInLiveTurn = false;
  let persistedStepCount = 0;

  for (const { entry, index } of activeBranch) {
    if (entry.type !== "message" || !isRecord(entry.message)) {
      continue;
    }

    const message = entry.message;
    const id = entry.id ?? `entry-${index}`;
    const afterBaseline = liveTurn !== undefined && index >= liveTurn.baselineEntryCount;

    if (message.role === "user") {
      const { text, attachments } = extractUserContent(message.content, sessionId);

      if (text !== "" || attachments.length > 0) {
        items.push({ kind: "user", id, parentId: entry.parentId ?? null, text, attachments });

        if (afterBaseline) {
          persistedUserInLiveTurn = true;
        }
      }

      continue;
    }

    if (message.role === "assistant") {
      const blocks = extractAssistantBlocks(message.content, toolResults, liveTools);

      if (blocks.length > 0) {
        items.push({ kind: "assistant", id, blocks });

        if (afterBaseline) {
          persistedStepCount += 1;
        }
      }
    }
  }

  if (liveTurn !== undefined) {
    if (liveTurn.userTrigger !== undefined && !persistedUserInLiveTurn) {
      items.push({
        kind: "user",
        id: `live-user-${liveTurn.runId}`,
        parentId: null,
        text: liveTurn.userTrigger.text,
        attachments: liveTriggerAttachments(liveTurn.userTrigger, sessionId),
      });
    }

    const unpersistedSteps = liveTurn.steps
      .slice(persistedStepCount)
      .filter((step) => step.blocks.length > 0);

    if (unpersistedSteps.length === 0 && persistedStepCount === 0) {
      items.push({
        kind: "assistant",
        id: `live-assistant-${liveTurn.runId}-0`,
        blocks: [],
        streaming: true,
      });
    } else {
      unpersistedSteps.forEach((step, offset) => {
        const stepNumber = persistedStepCount + offset;

        items.push({
          kind: "assistant",
          id: `live-assistant-${liveTurn.runId}-${stepNumber}`,
          blocks: step.blocks,
          streaming: !step.sealed,
        });
      });
    }
  }

  return withThinkingIds(items);
}

/**
 * Numbers thinking blocks by assistant step and position in the step, so a block keeps its id
 * when the live turn is replaced by its persisted entries. Live steps can merge thinking blocks
 * that the persisted message keeps apart, so numbering restarts in each step to contain the drift.
 */
function withThinkingIds(items: readonly TranscriptItem<LiveAssistantBlock>[]): DisplayItem[] {
  let stepCount = 0;

  return items.map((item) => {
    if (item.kind === "user") {
      return item;
    }

    const step = item.blocks.length > 0 ? stepCount++ : stepCount;
    let thinkingCount = 0;

    return {
      ...item,
      blocks: item.blocks.map((block) =>
        block.kind === "thinking" ? { ...block, id: `thinking-${step}-${thinkingCount++}` } : block,
      ),
    };
  });
}

export type ToolRunSlot =
  | { kind: "lead"; tools: [DisplayToolBlock, ...DisplayToolBlock[]] }
  | { kind: "folded" };

/** Groups consecutive foldable tool calls across a turn's steps. Thinking does not break a run. */
export function foldToolRuns(
  items: readonly DisplayItem[],
  isFoldable: (tool: DisplayToolBlock) => boolean,
): Map<string, ToolRunSlot> {
  const slots = new Map<string, ToolRunSlot>();
  let run: DisplayToolBlock[] = [];
  const closeRun = () => {
    const [lead, ...rest] = run;

    if (lead !== undefined && rest.length > 0) {
      slots.set(lead.toolCallId, { kind: "lead", tools: [lead, ...rest] });

      for (const tool of rest) {
        slots.set(tool.toolCallId, { kind: "folded" });
      }
    }

    run = [];
  };

  for (const item of items) {
    if (item.kind === "user") {
      closeRun();
      continue;
    }

    for (const block of item.blocks) {
      if (block.kind === "tool" && isFoldable(block)) {
        run.push(block);
      } else if (block.kind !== "thinking") {
        closeRun();
      }
    }
  }

  closeRun();

  return slots;
}

function extractContentList(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) {
    return value;
  }

  if (isRecord(value) && Array.isArray(value.content)) {
    return value.content;
  }

  return undefined;
}

export function formatToolPayload(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  const contentList = extractContentList(value);

  if (contentList !== undefined) {
    const texts = extractTextParts(contentList);

    if (texts.length > 0) {
      return texts.join("\n");
    }
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
