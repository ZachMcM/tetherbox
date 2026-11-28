import type { Spec } from "@json-render/react";
import {
  artifactBaseName,
  inferArtifactKindFromPath,
  normalizeArtifactRelativePath,
  parseRenderUiArgs,
  PRESENT_ARTIFACT_TOOL_NAME,
  presentArtifactArgsSchema,
  presentedArtifactResultSchema,
  RENDER_UI_TOOL_NAME,
  type ArtifactKind,
  type RenderUiPlacement,
} from "@tetherbox/core/app";
import { formatToolPayload, type DisplayItem, type DisplayToolBlock } from "./transcript.ts";

export type SessionArtifact =
  | {
      kind: "file";
      id: string;
      title: string;
      path: string;
      fileKind: ArtifactKind;
      status: DisplayToolBlock["status"];
    }
  | {
      kind: "ui";
      id: string;
      title: string;
      spec: Spec;
      placement: RenderUiPlacement;
      status: DisplayToolBlock["status"];
    };

export type FileArtifact = Extract<SessionArtifact, { kind: "file" }>;
export type UiArtifact = Extract<SessionArtifact, { kind: "ui" }>;

function parsePresentedResult(result: unknown): FileArtifact | undefined {
  if (result === undefined) {
    return undefined;
  }

  const formatted = formatToolPayload(result);

  try {
    const parsed = presentedArtifactResultSchema.safeParse(JSON.parse(formatted));

    if (!parsed.success) {
      return undefined;
    }

    const normalized = normalizeArtifactRelativePath(parsed.data.path);

    if (normalized === undefined) {
      return undefined;
    }

    return {
      kind: "file",
      id: "",
      title: parsed.data.title,
      path: normalized,
      fileKind: parsed.data.kind,
      status: "done",
    };
  } catch {
    return undefined;
  }
}

export function parsePresentArtifactTool(tool: DisplayToolBlock): FileArtifact | undefined {
  if (tool.toolName !== PRESENT_ARTIFACT_TOOL_NAME || tool.status === "error") {
    return undefined;
  }

  const fromResult = parsePresentedResult(tool.result);

  if (fromResult !== undefined) {
    return { ...fromResult, id: tool.toolCallId, status: tool.status };
  }

  const parsedArgs = presentArtifactArgsSchema.safeParse(tool.args);

  if (!parsedArgs.success) {
    return undefined;
  }

  const normalized = normalizeArtifactRelativePath(parsedArgs.data.path);

  if (normalized === undefined) {
    return undefined;
  }

  const fileKind = parsedArgs.data.kind ?? inferArtifactKindFromPath(normalized);

  if (fileKind === undefined) {
    return undefined;
  }

  return {
    kind: "file",
    id: tool.toolCallId,
    title: parsedArgs.data.title ?? artifactBaseName(normalized),
    path: normalized,
    fileKind,
    status: tool.status,
  };
}

export function parseRenderUiTool(tool: DisplayToolBlock): UiArtifact | undefined {
  if (tool.toolName !== RENDER_UI_TOOL_NAME || tool.status === "error") {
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
    status: tool.status,
  };
}

export function extractSessionArtifacts(items: readonly DisplayItem[]): SessionArtifact[] {
  const artifacts: SessionArtifact[] = [];

  for (const item of items) {
    if (item.kind !== "assistant") {
      continue;
    }

    for (const block of item.blocks) {
      if (block.kind !== "tool") {
        continue;
      }

      const fileArtifact = parsePresentArtifactTool(block);

      if (fileArtifact !== undefined) {
        artifacts.push(fileArtifact);
        continue;
      }

      const uiArtifact = parseRenderUiTool(block);

      if (uiArtifact !== undefined) {
        artifacts.push(uiArtifact);
      }
    }
  }

  return artifacts;
}
