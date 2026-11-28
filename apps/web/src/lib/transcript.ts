import type { TranscriptEntry, TurnAttachment } from "@tetherbox/core/app";
import { formatAttachmentSize } from "../components/composer-attachments.tsx";
import { sessionAttachmentUrl } from "./api.ts";
import type { LiveAssistantBlock, LiveToolCall, LiveTurnState } from "./live/turn-state.ts";

export type DisplayToolBlock = LiveToolCall & { kind: "tool" };
export type AssistantBlock = LiveAssistantBlock;

export type DisplayUserAttachment =
  | {
      kind: "image";
      src: string;
      name?: string;
      sizeLabel?: string;
    }
  | {
      kind: "file";
      name: string;
      mimeType?: string;
      sizeLabel?: string;
      href?: string;
    };

export type DisplayItem =
  | { kind: "user"; id: string; text: string; attachments: DisplayUserAttachment[] }
  | {
      kind: "assistant";
      id: string;
      blocks: AssistantBlock[];
      streaming?: boolean;
    };

const ATTACHED_FILES_HEADER = "Attached files:\n";
const ATTACHED_FILE_LINE_REGEX = /^- (.+) \(([^,]+), ([^)]+)\): (.+)$/;
const PROMPT_IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

interface PersistedToolOutcome {
  result: unknown;
  isError: boolean;
  durationMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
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
): AssistantBlock[] {
  if (typeof content === "string") {
    return content.trim() === "" ? [] : [{ kind: "text", text: content }];
  }

  if (!Array.isArray(content)) {
    return [];
  }

  const blocks: AssistantBlock[] = [];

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

function extractAttachmentHref(path: string, sessionId?: string): string | undefined {
  if (sessionId === undefined) {
    return undefined;
  }

  const marker = `${sessionId}.attachments/`;
  const markerIndex = path.indexOf(marker);

  if (markerIndex === -1) {
    return undefined;
  }

  const rest = path.slice(markerIndex + marker.length);
  const slashIndex = rest.indexOf("/");

  if (slashIndex <= 0) {
    return undefined;
  }

  const attachmentId = rest.slice(0, slashIndex);

  return sessionAttachmentUrl(sessionId, attachmentId);
}

function parseAttachedFilesSection(
  rawText: string,
  sessionId?: string,
): { text: string; files: DisplayUserAttachment[] } {
  const headerIndex = rawText.startsWith(ATTACHED_FILES_HEADER)
    ? 0
    : rawText.lastIndexOf(`\n\n${ATTACHED_FILES_HEADER}`);

  if (headerIndex === -1) {
    return { text: rawText, files: [] };
  }

  const sectionStart =
    headerIndex === 0
      ? ATTACHED_FILES_HEADER.length
      : headerIndex + 2 + ATTACHED_FILES_HEADER.length;
  const sectionLines = rawText.slice(sectionStart).split("\n");
  const files: DisplayUserAttachment[] = [];

  for (const line of sectionLines) {
    const match = ATTACHED_FILE_LINE_REGEX.exec(line);

    if (match === null) {
      return { text: rawText, files: [] };
    }

    const [, name, mimeType, sizeLabel, path] = match;

    if (
      name === undefined ||
      mimeType === undefined ||
      sizeLabel === undefined ||
      path === undefined
    ) {
      return { text: rawText, files: [] };
    }

    const href = extractAttachmentHref(path, sessionId);

    files.push({
      kind: "file",
      name,
      mimeType,
      sizeLabel,
      ...(href !== undefined ? { href } : {}),
    });
  }

  if (files.length === 0) {
    return { text: rawText, files: [] };
  }

  return {
    text: headerIndex === 0 ? "" : rawText.slice(0, headerIndex),
    files,
  };
}

function extractUserContent(
  content: unknown,
  sessionId?: string,
): { text: string; attachments: DisplayUserAttachment[] } {
  const rawText = extractTextContent(content);
  const { text, files } = parseAttachedFilesSection(rawText, sessionId);
  const images: DisplayUserAttachment[] = [];

  if (Array.isArray(content)) {
    for (const part of content) {
      if (
        isRecord(part) &&
        part.type === "image" &&
        typeof part.data === "string" &&
        typeof part.mimeType === "string"
      ) {
        images.push({
          kind: "image",
          src: `data:${part.mimeType};base64,${part.data}`,
        });
      }
    }
  }

  return { text, attachments: [...images, ...files] };
}

function mapLiveTriggerAttachments(
  attachments: readonly TurnAttachment[] | undefined,
  sessionId?: string,
): DisplayUserAttachment[] {
  if (attachments === undefined || attachments.length === 0) {
    return [];
  }

  return attachments.map((attachment) => {
    const url =
      sessionId !== undefined ? sessionAttachmentUrl(sessionId, attachment.id) : undefined;
    const sizeLabel = formatAttachmentSize(attachment.size);

    if (PROMPT_IMAGE_MIME_TYPES.has(attachment.mimeType) && url !== undefined) {
      return {
        kind: "image",
        src: url,
        name: attachment.name,
        sizeLabel,
      };
    }

    return {
      kind: "file",
      name: attachment.name,
      mimeType: attachment.mimeType,
      sizeLabel,
      ...(url !== undefined ? { href: url } : {}),
    };
  });
}

export function buildDisplayItems(
  entries: readonly TranscriptEntry[],
  liveTurn: LiveTurnState | undefined,
  sessionId?: string,
): DisplayItem[] {
  const toolResults = new Map<string, PersistedToolOutcome>();

  for (const entry of entries) {
    if (entry.type !== "message" || !isRecord(entry.message)) {
      continue;
    }

    const message = entry.message;

    if (message.role === "toolResult" && typeof message.toolCallId === "string") {
      toolResults.set(message.toolCallId, {
        result: message.content,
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

  const items: DisplayItem[] = [];
  let persistedUserInLiveTurn = false;
  let persistedStepCount = 0;

  entries.forEach((entry, index) => {
    if (entry.type !== "message" || !isRecord(entry.message)) {
      return;
    }

    const message = entry.message;
    const id = entry.id ?? `entry-${index}`;
    const afterBaseline = liveTurn !== undefined && index >= liveTurn.baselineEntryCount;

    if (message.role === "user") {
      const { text, attachments } = extractUserContent(message.content, sessionId);

      if (text !== "" || attachments.length > 0) {
        items.push({ kind: "user", id, text, attachments });

        if (afterBaseline) {
          persistedUserInLiveTurn = true;
        }
      }

      return;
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
  });

  if (liveTurn !== undefined) {
    const liveAttachments = mapLiveTriggerAttachments(liveTurn.triggerAttachments, sessionId);
    const liveText = liveTurn.triggerText ?? "";

    if ((liveText !== "" || liveAttachments.length > 0) && !persistedUserInLiveTurn) {
      items.push({
        kind: "user",
        id: `live-user-${liveTurn.runId}`,
        text: liveText,
        attachments: liveAttachments,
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

  return items;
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
