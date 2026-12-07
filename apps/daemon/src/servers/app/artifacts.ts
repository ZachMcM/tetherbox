import { join } from "node:path";
import { normalizeBotRelativePath, servedMimeTypeForPath, sessionIdSchema } from "@tetherbox/core";
import type { Context } from "hono";
import type { SessionTable } from "../../db/sessions.ts";
import { ContainedFileError, isMissing, readContainedFile } from "../../file-store.ts";
import type { BotRegistry } from "../../bots/registry.ts";

const MAX_ARTIFACT_BYTES = 50 * 1024 * 1024;

export function createSessionArtifactHandler({
  sessions,
  registry,
}: {
  sessions: SessionTable;
  registry: BotRegistry;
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

    const relativePath = normalizeBotRelativePath(rawPath);

    if (relativePath === undefined) {
      return c.json({ error: "invalid path" }, 400);
    }

    const mimeType = servedMimeTypeForPath(relativePath);

    if (mimeType === undefined) {
      return c.json({ error: "unsupported file type" }, 415);
    }

    const session = sessions.get(parsedSessionId.data);

    if (session === undefined) {
      return c.json({ error: `session "${parsedSessionId.data}" not found` }, 404);
    }

    const bot = registry.get(session.botId);

    if (bot === undefined) {
      return c.json({ error: `bot "${session.botId}" not found` }, 404);
    }

    let bytes: Buffer;

    try {
      bytes = await readContainedFile(registry.botsDir, join(bot.dir, relativePath), {
        maxBytes: MAX_ARTIFACT_BYTES,
      });
    } catch (error) {
      if (isMissing(error)) {
        return c.json({ error: "artifact not found" }, 404);
      }

      if (error instanceof ContainedFileError) {
        switch (error.kind) {
          case "escapes-root":
          case "symlink":
            return c.json({ error: "artifact path escapes bot directory" }, 403);
          case "not-regular-file":
            return c.json({ error: "artifact path is not a file" }, 400);
          case "too-large":
            return c.json({ error: "artifact exceeds maximum allowed size" }, 413);
          default: {
            const exhaustive: never = error.kind;

            throw exhaustive;
          }
        }
      }

      throw error;
    }

    const headers = new Headers({
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-cache",
    });

    if (mimeType.startsWith("text/html") || mimeType === "image/svg+xml") {
      headers.set("Content-Security-Policy", "sandbox allow-scripts");
    }

    return new Response(new Uint8Array(bytes), { status: 200, headers });
  };
}
