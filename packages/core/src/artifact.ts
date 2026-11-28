import { z } from "zod";

export const PRESENT_ARTIFACT_TOOL_NAME = "present_artifact";

export const artifactKindSchema = z.enum(["markdown", "image", "html", "pdf"]);
export type ArtifactKind = z.infer<typeof artifactKindSchema>;

export const presentArtifactArgsSchema = z.object({
  path: z.string().min(1).max(1000),
  title: z.string().min(1).max(200).optional(),
  kind: artifactKindSchema.optional(),
});
export type PresentArtifactArgs = z.infer<typeof presentArtifactArgsSchema>;

export const presentedArtifactResultSchema = z.object({
  path: z.string().min(1),
  kind: artifactKindSchema,
  title: z.string().min(1),
});
export type PresentedArtifactResult = z.infer<typeof presentedArtifactResultSchema>;

interface ArtifactExtensionMeta {
  kind: ArtifactKind;
  mimeType: string;
}

const ARTIFACT_EXTENSIONS: Readonly<Record<string, ArtifactExtensionMeta>> = {
  ".md": { kind: "markdown", mimeType: "text/markdown; charset=utf-8" },
  ".markdown": { kind: "markdown", mimeType: "text/markdown; charset=utf-8" },
  ".png": { kind: "image", mimeType: "image/png" },
  ".jpg": { kind: "image", mimeType: "image/jpeg" },
  ".jpeg": { kind: "image", mimeType: "image/jpeg" },
  ".gif": { kind: "image", mimeType: "image/gif" },
  ".webp": { kind: "image", mimeType: "image/webp" },
  ".avif": { kind: "image", mimeType: "image/avif" },
  ".svg": { kind: "image", mimeType: "image/svg+xml" },
  ".html": { kind: "html", mimeType: "text/html; charset=utf-8" },
  ".htm": { kind: "html", mimeType: "text/html; charset=utf-8" },
  ".pdf": { kind: "pdf", mimeType: "application/pdf" },
};

const DEFERRED_OFFICE_EXTENSIONS = new Set([".pptx", ".docx", ".xlsx"]);

function extractExtension(filePath: string): string | undefined {
  const normalized = filePath.replaceAll("\\", "/");
  const base = normalized.slice(normalized.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");

  if (dot <= 0) {
    return undefined;
  }

  return base.slice(dot).toLowerCase();
}

export function isDeferredOfficePath(filePath: string): boolean {
  const ext = extractExtension(filePath);

  return ext !== undefined && DEFERRED_OFFICE_EXTENSIONS.has(ext);
}

export function inferArtifactKindFromPath(filePath: string): ArtifactKind | undefined {
  const ext = extractExtension(filePath);

  return ext !== undefined ? ARTIFACT_EXTENSIONS[ext]?.kind : undefined;
}

export function artifactMimeTypeForPath(filePath: string): string | undefined {
  const ext = extractExtension(filePath);

  return ext !== undefined ? ARTIFACT_EXTENSIONS[ext]?.mimeType : undefined;
}

export function normalizeArtifactRelativePath(rawPath: string): string | undefined {
  const trimmed = rawPath.trim().replaceAll("\\", "/");

  if (trimmed === "" || trimmed.includes("\0") || trimmed.startsWith("/")) {
    return undefined;
  }

  const parts = trimmed.split("/").filter((part) => part !== "" && part !== ".");

  if (parts.length === 0 || parts.some((part) => part === "..")) {
    return undefined;
  }

  return parts.join("/");
}

export function artifactBaseName(filePath: string): string {
  const normalized = filePath.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");

  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function sessionArtifactUrl(sessionId: string, path: string): string {
  const params = new URLSearchParams({ path });

  return `/api/sessions/${encodeURIComponent(sessionId)}/artifact?${params.toString()}`;
}
