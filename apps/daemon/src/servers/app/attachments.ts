import { readFile } from "node:fs/promises";
import {
  attachmentIdSchema,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  RpcError,
  sessionIdSchema,
} from "@tetherbox/core";
import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { DaemonConfig } from "../../config.ts";
import type { SessionTable } from "../../db/sessions.ts";
import { isMissing } from "../../file-store.ts";
import { readSessionAttachment, saveSessionAttachments } from "../../sessions/attachments.ts";

const MAX_UPLOAD_REQUEST_BYTES =
  MAX_ATTACHMENT_BYTES * MAX_ATTACHMENTS_PER_MESSAGE + 2 * 1024 * 1024;
const SAFE_INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

function extractUploadedFiles(formData: FormData): File[] {
  const files: File[] = [];

  for (const value of formData.values()) {
    if (value instanceof File) {
      files.push(value);
    }
  }

  return files;
}

function escapeHeaderFilename(name: string): string {
  return name.replace(/["\\\r\n]/g, "_");
}

export function createAttachmentRoutes({
  config,
  sessions,
}: {
  config: DaemonConfig;
  sessions: SessionTable;
}) {
  return new Hono()
    .post("/sessions/:sessionId/attachments", async (c) => {
      const parsedSessionId = sessionIdSchema.safeParse(c.req.param("sessionId"));

      if (!parsedSessionId.success) {
        return c.json({ error: "Invalid session id." }, 400);
      }

      const session = sessions.get(parsedSessionId.data);

      if (session === undefined) {
        return c.json({ error: `session "${parsedSessionId.data}" not found` }, 404);
      }

      const contentLengthHeader = c.req.header("content-length");

      if (contentLengthHeader !== undefined) {
        const contentLength = Number(contentLengthHeader);

        if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_REQUEST_BYTES) {
          return c.json({ error: "Upload payload exceeds the maximum allowed size." }, 413);
        }
      }

      let formData: FormData;

      try {
        formData = await c.req.formData();
      } catch {
        return c.json({ error: "Expected multipart/form-data upload." }, 400);
      }

      const files = extractUploadedFiles(formData);

      try {
        const attachments = await saveSessionAttachments(
          config.sessionsDir,
          session.profileId,
          session.id,
          files,
        );

        return c.json({ attachments }, 201);
      } catch (error) {
        if (error instanceof RpcError) {
          return c.json({ error: error.message }, error.status as ContentfulStatusCode);
        }

        throw error;
      }
    })
    .get("/sessions/:sessionId/attachments/:attachmentId", async (c) => {
      const parsedSessionId = sessionIdSchema.safeParse(c.req.param("sessionId"));
      const parsedAttachmentId = attachmentIdSchema.safeParse(c.req.param("attachmentId"));

      if (!parsedSessionId.success || !parsedAttachmentId.success) {
        return c.json({ error: "Invalid attachment request." }, 400);
      }

      const session = sessions.get(parsedSessionId.data);

      if (session === undefined) {
        return c.json({ error: `session "${parsedSessionId.data}" not found` }, 404);
      }

      const attachment = await readSessionAttachment(
        config.sessionsDir,
        session.profileId,
        session.id,
        parsedAttachmentId.data,
      );

      if (attachment === undefined) {
        return c.json({ error: "Attachment not found." }, 404);
      }

      let bytes: Buffer;

      try {
        bytes = await readFile(attachment.path);
      } catch (error) {
        if (isMissing(error)) {
          return c.json({ error: "Attachment file not found." }, 404);
        }

        throw error;
      }

      const disposition = SAFE_INLINE_IMAGE_TYPES.has(attachment.mimeType)
        ? "inline"
        : "attachment";

      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "Content-Type": attachment.mimeType,
          "Content-Disposition": `${disposition}; filename="${escapeHeaderFilename(attachment.name)}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=3600",
        },
      });
    });
}
