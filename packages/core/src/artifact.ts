import { z } from "zod";

export const PRESENT_ARTIFACT_TOOL_NAME = "present_artifact";
export const SHOW_FILE_TOOL_NAME = "show_file";

const artifactKindSchema = z.enum(["html", "react"]);
export type ArtifactKind = z.infer<typeof artifactKindSchema>;

const fileKindSchema = z.enum(["markdown", "image", "pdf"]);
export type FileKind = z.infer<typeof fileKindSchema>;

export const displayFileArgsSchema = z.object({
  path: z.string().min(1).max(1000),
  title: z.string().min(1).max(200).optional(),
});

export const displayedFileResultSchema = z.object({
  path: z.string().min(1),
  kind: z.union([artifactKindSchema, fileKindSchema]),
  title: z.string().min(1),
});

interface ExtensionMeta<K> {
  kind: K;
  mimeType: string;
}

const ARTIFACT_EXTENSIONS: Readonly<Record<string, ExtensionMeta<ArtifactKind>>> = {
  ".html": { kind: "html", mimeType: "text/html; charset=utf-8" },
  ".htm": { kind: "html", mimeType: "text/html; charset=utf-8" },
  ".jsx": { kind: "react", mimeType: "text/plain; charset=utf-8" },
  ".tsx": { kind: "react", mimeType: "text/plain; charset=utf-8" },
};

const FILE_EXTENSIONS: Readonly<Record<string, ExtensionMeta<FileKind>>> = {
  ".md": { kind: "markdown", mimeType: "text/markdown; charset=utf-8" },
  ".markdown": { kind: "markdown", mimeType: "text/markdown; charset=utf-8" },
  ".png": { kind: "image", mimeType: "image/png" },
  ".jpg": { kind: "image", mimeType: "image/jpeg" },
  ".jpeg": { kind: "image", mimeType: "image/jpeg" },
  ".gif": { kind: "image", mimeType: "image/gif" },
  ".webp": { kind: "image", mimeType: "image/webp" },
  ".avif": { kind: "image", mimeType: "image/avif" },
  ".svg": { kind: "image", mimeType: "image/svg+xml" },
  ".pdf": { kind: "pdf", mimeType: "application/pdf" },
};

export const ARTIFACT_FILE_EXTENSIONS = Object.keys(ARTIFACT_EXTENSIONS);
export const SHOWABLE_FILE_EXTENSIONS = Object.keys(FILE_EXTENSIONS);

function extensionOf(filePath: string): string | undefined {
  const base = filePath.slice(filePath.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");

  return dot > 0 ? base.slice(dot).toLowerCase() : undefined;
}

function lookup<K>(
  table: Readonly<Record<string, ExtensionMeta<K>>>,
  filePath: string,
): ExtensionMeta<K> | undefined {
  const extension = extensionOf(filePath);

  return extension === undefined ? undefined : table[extension];
}

export function inferArtifactKindFromPath(filePath: string): ArtifactKind | undefined {
  return lookup(ARTIFACT_EXTENSIONS, filePath)?.kind;
}

export function inferFileKindFromPath(filePath: string): FileKind | undefined {
  return lookup(FILE_EXTENSIONS, filePath)?.kind;
}

export function servedMimeTypeForPath(filePath: string): string | undefined {
  return (lookup(ARTIFACT_EXTENSIONS, filePath) ?? lookup(FILE_EXTENSIONS, filePath))?.mimeType;
}

export function normalizeProfileRelativePath(rawPath: string): string | undefined {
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
