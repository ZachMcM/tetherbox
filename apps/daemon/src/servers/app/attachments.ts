import {
  attachmentIdSchema,
  isPromptImageMimeType,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  RpcError,
  sessionIdSchema,
  type SessionRecord,
} from "@tetherbox/core";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { DaemonConfig } from "../../config.ts";
import type { SessionTable } from "../../db/sessions.ts";
import { ContainedFileError, isMissing } from "../../file-store.ts";
import {
  readSessionAttachment,
  readSessionAttachmentBytes,
  saveSessionAttachments,
} from "../../sessions/attachments.ts";

const MAX_UPLOAD_REQUEST_BYTES =
  MAX_ATTACHMENT_BYTES * MAX_ATTACHMENTS_PER_MESSAGE + 2 * 1024 * 1024;

function contentDisposition(mimeType: string, name: string): string {
  const disposition = isPromptImageMimeType(mimeType) ? "inline" : "attachment";
  const asciiName = name.replace(/[^\x20-\x7e]|["\\]/g, "_");

  return `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export function createAttachmentRoutes({
  config,
  sessions,
}: {
  config: DaemonConfig;
  sessions: SessionTable;
}) {
  const requireSession = (rawSessionId: string): SessionRecord => {
    const sessionId = sessionIdSchema.safeParse(rawSessionId);
    const session = sessionId.success ? sessions.get(sessionId.data) : undefined;

    if (session === undefined) {
      throw new RpcError(404, `session "${rawSessionId}" not found`);
    }

    return session;
  };

  return new Hono()
    .onError((error, c) => {
      if (error instanceof RpcError) {
        return c.json({ error: error.message }, error.status);
      }

      throw error;
    })
    .post(
      "/sessions/:sessionId/attachments",
      bodyLimit({
        maxSize: MAX_UPLOAD_REQUEST_BYTES,
        onError: (c) => c.json({ error: "Upload exceeds the maximum allowed size." }, 413),
      }),
      async (c) => {
        const session = requireSession(c.req.param("sessionId"));
        const formData = await c.req.formData().catch(() => {
          throw new RpcError(400, "Expected a multipart/form-data upload.");
        });
        const files = formData.getAll("files").filter((value) => value instanceof File);
        const attachments = await saveSessionAttachments(
          config.sessionsDir,
          session.botId,
          session.id,
          files,
        );

        return c.json({ attachments }, 201);
      },
    )
    .get("/sessions/:sessionId/attachments/:attachmentId", async (c) => {
      const session = requireSession(c.req.param("sessionId"));
      const attachmentId = attachmentIdSchema.safeParse(c.req.param("attachmentId"));
      const attachment = attachmentId.success
        ? await readSessionAttachment(
            config.sessionsDir,
            session.botId,
            session.id,
            attachmentId.data,
          )
        : undefined;

      if (attachment === undefined) {
        throw new RpcError(404, "Attachment not found.");
      }

      let bytes: Buffer;

      try {
        bytes = await readSessionAttachmentBytes(
          config.sessionsDir,
          session.botId,
          session.id,
          attachment,
        );
      } catch (error) {
        if (isMissing(error)) {
          throw new RpcError(404, "Attachment not found.");
        }

        if (error instanceof ContainedFileError) {
          if (error.kind === "too-large") {
            throw new RpcError(413, "Attachment exceeds the maximum allowed size.");
          }

          throw new RpcError(404, "Attachment not found.");
        }

        throw error;
      }

      return new Response(new Uint8Array(bytes), {
        headers: {
          "Content-Type": attachment.mimeType,
          "Content-Disposition": contentDisposition(attachment.mimeType, attachment.name),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=3600",
        },
      });
    });
}
