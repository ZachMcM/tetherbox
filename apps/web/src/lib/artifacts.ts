import type { Spec } from "@json-render/react";
import {
  parseRenderUiArgs,
  PRESENT_ARTIFACT_TOOL_NAME,
  presentedArtifactResultSchema,
  RENDER_UI_TOOL_NAME,
  type ArtifactKind,
  type RenderUiPlacement,
} from "@tetherbox/core/app";
import { formatToolPayload, type DisplayItem, type DisplayToolBlock } from "./transcript.ts";

export type SessionArtifact =
  | { kind: "file"; id: string; title: string; path: string; fileKind: ArtifactKind }
  | { kind: "ui"; id: string; title: string; spec: Spec; placement: RenderUiPlacement };

export type FileArtifact = Extract<SessionArtifact, { kind: "file" }>;

export function artifactKindLabel(artifact: SessionArtifact): string {
  return artifact.kind === "ui" ? "UI" : artifact.fileKind.toUpperCase();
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

function parsePresentArtifactTool(tool: DisplayToolBlock): SessionArtifact | undefined {
  if (tool.status !== "done" || tool.result === undefined) {
    return undefined;
  }

  const parsed = presentedArtifactResultSchema.safeParse(parseJson(formatToolPayload(tool.result)));

  if (!parsed.success) {
    return undefined;
  }

  return {
    kind: "file",
    id: tool.toolCallId,
    title: parsed.data.title,
    path: parsed.data.path,
    fileKind: parsed.data.kind,
  };
}

function parseRenderUiTool(tool: DisplayToolBlock): SessionArtifact | undefined {
  if (tool.status === "error") {
    return undefined;
  }

  const parsed = parseRenderUiArgs(tool.args);

  if (!parsed.ok) {
    return undefined;
  }

  return {
    kind: "ui",
    id: tool.toolCallId,
    title: parsed.data.title ?? "Interactive UI",
    spec: parsed.data.spec,
    placement: parsed.data.placement,
  };
}

export function parseArtifactTool(tool: DisplayToolBlock): SessionArtifact | undefined {
  switch (tool.toolName) {
    case PRESENT_ARTIFACT_TOOL_NAME:
      return parsePresentArtifactTool(tool);
    case RENDER_UI_TOOL_NAME:
      return parseRenderUiTool(tool);
    default:
      return undefined;
  }
}

export function extractSessionArtifacts(items: readonly DisplayItem[]): SessionArtifact[] {
  return items.flatMap((item) =>
    item.kind === "assistant"
      ? item.blocks.flatMap((block) => {
          const artifact = block.kind === "tool" ? parseArtifactTool(block) : undefined;

          return artifact === undefined ? [] : [artifact];
        })
      : [],
  );
}
