import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
  artifactMimeTypeForPath,
  isDeferredOfficePath,
  normalizeArtifactRelativePath,
  sessionIdSchema,
} from "@tetherbox/core";
import type { Context } from "hono";
import type { SessionTable } from "../../db/sessions.ts";
import { isMissing } from "../../file-store.ts";
import type { ProfileRegistry } from "../../profiles/registry.ts";

const MAX_ARTIFACT_BYTES = 50 * 1024 * 1024;

export function createSessionArtifactHandler({
  sessions,
  registry,
}: {
  sessions: SessionTable;
  registry: ProfileRegistry;
}) {
  return async (c: Context) => {
    const parsedSessionId = sessionIdSchema.safeParse(c.req.param("sessionId"));

    if (!parsedSessionId.success) {
      return c.json({ error: "invalid sessionId" }, 400);
    }

    const rawPath = c.req.query("path");

    if (rawPath === undefined) {
      return c.json({ error: "path query parameter is required" }, 400);
    }

    const relativePath = normalizeArtifactRelativePath(rawPath);

    if (relativePath === undefined) {
      return c.json({ error: "invalid artifact path" }, 400);
    }

    if (isDeferredOfficePath(relativePath)) {
      return c.json({ error: "office document formats are not supported" }, 415);
    }

    const mimeType = artifactMimeTypeForPath(relativePath);

    if (mimeType === undefined) {
      return c.json({ error: "unsupported artifact file type" }, 415);
    }

    const session = sessions.get(parsedSessionId.data);

    if (session === undefined) {
      return c.json({ error: `session "${parsedSessionId.data}" not found` }, 404);
    }

    const profile = registry.get(session.profileId);

    if (profile === undefined) {
      return c.json({ error: `profile "${session.profileId}" not found` }, 404);
    }

    let profileRoot: string;
    let resolvedPath: string;

    try {
      profileRoot = await realpath(profile.dir);
      resolvedPath = await realpath(resolve(profileRoot, relativePath));
    } catch (error) {
      if (isMissing(error)) {
        return c.json({ error: "artifact not found" }, 404);
      }

      throw error;
    }

    if (resolvedPath === profileRoot || !resolvedPath.startsWith(`${profileRoot}${sep}`)) {
      return c.json({ error: "artifact path escapes profile directory" }, 403);
    }

    const info = await stat(resolvedPath);

    if (!info.isFile()) {
      return c.json({ error: "artifact path is not a file" }, 400);
    }

    if (info.size > MAX_ARTIFACT_BYTES) {
      return c.json({ error: "artifact exceeds maximum allowed size" }, 413);
    }

    const bytes = await readFile(resolvedPath);
    const headers = new Headers({
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-cache",
    });

    if (mimeType.startsWith("text/html") || mimeType === "image/svg+xml") {
      headers.set("Content-Security-Policy", "sandbox allow-scripts");
    }

    return new Response(bytes, { status: 200, headers });
  };
}
