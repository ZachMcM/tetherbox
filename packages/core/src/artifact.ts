import { z } from "zod";

export const PRESENT_ARTIFACT_TOOL_NAME = "present_artifact";

const artifactKindSchema = z.enum(["markdown", "image", "html", "pdf"]);
export type ArtifactKind = z.infer<typeof artifactKindSchema>;

export const presentArtifactArgsSchema = z.object({
  path: z.string().min(1).max(1000),
  title: z.string().min(1).max(200).optional(),
});

export const presentedArtifactResultSchema = z.object({
  path: z.string().min(1),
  kind: artifactKindSchema,
  title: z.string().min(1),
});

const ARTIFACT_EXTENSIONS: Readonly<Record<string, { kind: ArtifactKind; mimeType: string }>> = {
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

export const ARTIFACT_FILE_EXTENSIONS = Object.keys(ARTIFACT_EXTENSIONS);

function artifactExtensionMeta(filePath: string) {
  const base = filePath.slice(filePath.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");

  return dot > 0 ? ARTIFACT_EXTENSIONS[base.slice(dot).toLowerCase()] : undefined;
}

export function inferArtifactKindFromPath(filePath: string): ArtifactKind | undefined {
  return artifactExtensionMeta(filePath)?.kind;
}

export function artifactMimeTypeForPath(filePath: string): string | undefined {
  return artifactExtensionMeta(filePath)?.mimeType;
}

export function normalizeArtifactRelativePath(rawPath: string): string | undefined {
  const trimmed = rawPath.trim();

  if (trimmed === "" || trimmed.includes("\0") || trimmed.startsWith("/")) {
    return undefined;
  }

  const parts = trimmed.split("/").filter((part) => part !== "" && part !== ".");

  if (parts.length === 0 || parts.includes("..")) {
    return undefined;
  }

  return parts.join("/");
}
