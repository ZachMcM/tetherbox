import {
  displayedFileResultSchema,
  PRESENT_ARTIFACT_TOOL_NAME,
  SHOW_FILE_TOOL_NAME,
  type ArtifactKind,
  type FileKind,
} from "@tetherbox/core/app";
import { formatToolPayload, type DisplayItem, type DisplayToolBlock } from "./transcript.ts";

export interface SessionArtifact {
  id: string;
  title: string;
  path: string;
  kind: ArtifactKind | FileKind;
}

export type PanelArtifact = SessionArtifact & { kind: Exclude<SessionArtifact["kind"], "image"> };

export function isPanelArtifact(artifact: SessionArtifact): artifact is PanelArtifact {
  return artifact.kind !== "image";
}

export function sessionArtifactUrl(sessionId: string, path: string): string {
  const params = new URLSearchParams({ path });

  return `/api/sessions/${encodeURIComponent(sessionId)}/artifact?${params.toString()}`;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const DISPLAY_TOOL_NAMES: ReadonlySet<string> = new Set([
  PRESENT_ARTIFACT_TOOL_NAME,
  SHOW_FILE_TOOL_NAME,
]);

export function parseArtifactTool(tool: DisplayToolBlock): SessionArtifact | undefined {
  if (
    !DISPLAY_TOOL_NAMES.has(tool.toolName) ||
    tool.status !== "done" ||
    tool.result === undefined
  ) {
    return undefined;
  }

  const parsed = displayedFileResultSchema.safeParse(parseJson(formatToolPayload(tool.result)));

  return parsed.success ? { id: tool.toolCallId, ...parsed.data } : undefined;
}

export function extractPanelArtifacts(items: readonly DisplayItem[]): PanelArtifact[] {
  return items.flatMap((item) =>
    item.kind === "assistant"
      ? item.blocks.flatMap((block) => {
          const artifact = block.kind === "tool" ? parseArtifactTool(block) : undefined;

          return artifact !== undefined && isPanelArtifact(artifact) ? [artifact] : [];
        })
      : [],
  );
}
