import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  attachmentIdSchema,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  RpcError,
  turnAttachmentSchema,
  type AttachmentId,
  type BotId,
  type SessionId,
  type TurnAttachment,
  type UploadedAttachment,
} from "@tetherbox/core";
import {
  assertContainedDirectory,
  assertContainedFile,
  ContainedFileError,
  isMissing,
  readContainedFile,
  readContainedJson,
} from "../file-store.ts";

const MAX_FILENAME_CHARS = 180;

function sessionAttachmentsDir(sessionsDir: string, botId: BotId, sessionId: SessionId): string {
  return join(sessionsDir, botId, `${sessionId}.attachments`);
}

function isDisallowedFilenameChar(char: string): boolean {
  const code = char.charCodeAt(0);

  return code <= 0x1f || code === 0x7f || char === "/" || char === "\\";
}

function sanitizeFilename(rawName: string): string {
  const leaf = Array.from(basename(rawName), (char) =>
    isDisallowedFilenameChar(char) ? "_" : char,
  )
    .join("")
    .trim()
    .replace(/^\.+/, "");

  return (leaf === "" ? "attachment" : leaf).slice(0, MAX_FILENAME_CHARS);
}

export async function saveSessionAttachments(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
  files: readonly File[],
): Promise<UploadedAttachment[]> {
  if (files.length === 0) {
    throw new RpcError(400, "At least one file is required.");
  }

  if (files.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    throw new RpcError(
      400,
      `Too many files. Up to ${MAX_ATTACHMENTS_PER_MESSAGE} files can be attached at once.`,
    );
  }

  const oversized = files.find((file) => file.size > MAX_ATTACHMENT_BYTES);

  if (oversized !== undefined) {
    const maxMb = Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024));

    throw new RpcError(413, `"${oversized.name}" exceeds the ${maxMb} MB file size limit.`);
  }

  const attachmentsDir = sessionAttachmentsDir(sessionsDir, botId, sessionId);
  const uploaded: UploadedAttachment[] = [];

  for (const file of files) {
    const attachment: UploadedAttachment = {
      id: attachmentIdSchema.parse(randomUUID()),
      name: sanitizeFilename(file.name),
      mimeType: file.type.trim() === "" ? "application/octet-stream" : file.type.trim(),
      size: file.size,
    };
    const fileDir = join(attachmentsDir, attachment.id);
    const record: TurnAttachment = { ...attachment, path: join(fileDir, attachment.name) };

    await mkdir(fileDir, { recursive: true });
    await writeFile(record.path, Buffer.from(await file.arrayBuffer()), { mode: 0o644 });
    await writeFile(join(attachmentsDir, `${attachment.id}.json`), JSON.stringify(record), {
      mode: 0o644,
    });
    uploaded.push(attachment);
  }

  return uploaded;
}

export async function readSessionAttachment(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
  attachmentId: AttachmentId,
): Promise<TurnAttachment | undefined> {
  const attachmentsDir = sessionAttachmentsDir(sessionsDir, botId, sessionId);

  try {
    const record = turnAttachmentSchema.safeParse(
      await readContainedJson(sessionsDir, join(attachmentsDir, `${attachmentId}.json`)),
    );

    if (!record.success) {
      return undefined;
    }

    await assertContainedDirectory(sessionsDir, attachmentsDir);
    await assertContainedFile(attachmentsDir, record.data.path, {
      maxBytes: MAX_ATTACHMENT_BYTES,
    });

    return record.data;
  } catch (error) {
    if (isMissing(error) || error instanceof SyntaxError || error instanceof ContainedFileError) {
      return undefined;
    }

    throw error;
  }
}

export async function readSessionAttachmentBytes(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
  attachment: TurnAttachment,
): Promise<Buffer> {
  const attachmentsDir = sessionAttachmentsDir(sessionsDir, botId, sessionId);

  await assertContainedDirectory(sessionsDir, attachmentsDir);

  return readContainedFile(attachmentsDir, attachment.path, {
    maxBytes: MAX_ATTACHMENT_BYTES,
  });
}

export async function resolveSessionAttachments(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
  attachmentIds: readonly AttachmentId[],
): Promise<TurnAttachment[]> {
  const resolved: TurnAttachment[] = [];

  for (const attachmentId of new Set(attachmentIds)) {
    const attachment = await readSessionAttachment(sessionsDir, botId, sessionId, attachmentId);

    if (attachment === undefined) {
      throw new RpcError(400, `Attachment "${attachmentId}" was not found in this session.`);
    }

    resolved.push(attachment);
  }

  return resolved;
}

export async function removeSessionAttachments(
  sessionsDir: string,
  botId: BotId,
  sessionId: SessionId,
): Promise<void> {
  await rm(sessionAttachmentsDir(sessionsDir, botId, sessionId), {
    recursive: true,
    force: true,
  });
}
