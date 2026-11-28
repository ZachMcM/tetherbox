import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import {
  attachmentIdSchema,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  RpcError,
  turnAttachmentSchema,
  type AttachmentId,
  type ProfileId,
  type SessionId,
  type TurnAttachment,
  type UploadedAttachment,
} from "@tetherbox/core";
import { isMissing } from "../file-store.ts";

const MAX_FILENAME_CHARS = 180;

export function sessionAttachmentsDir(
  sessionsDir: string,
  profileId: ProfileId,
  sessionId: SessionId,
): string {
  return join(sessionsDir, profileId, `${sessionId}.attachments`);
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
    .trim();
  const withoutLeadingDots = leaf.replace(/^\.+/, "");
  const fallback = withoutLeadingDots === "" ? "attachment" : withoutLeadingDots;

  return fallback.slice(0, MAX_FILENAME_CHARS);
}

function isWithinDir(dir: string, target: string): boolean {
  const resolvedDir = resolve(dir);
  const resolvedTarget = resolve(target);

  return resolvedTarget.startsWith(`${resolvedDir}${sep}`);
}

export async function saveSessionAttachments(
  sessionsDir: string,
  profileId: ProfileId,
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

  const maxMb = Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024));

  for (const file of files) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      throw new RpcError(413, `"${file.name}" exceeds the ${maxMb} MB file size limit.`);
    }
  }

  const attachmentsDir = sessionAttachmentsDir(sessionsDir, profileId, sessionId);

  await mkdir(attachmentsDir, { recursive: true });

  const uploaded: UploadedAttachment[] = [];

  for (const file of files) {
    const buffer = Buffer.from(await file.arrayBuffer());

    if (buffer.byteLength > MAX_ATTACHMENT_BYTES) {
      throw new RpcError(413, `"${file.name}" exceeds the ${maxMb} MB file size limit.`);
    }

    const id = attachmentIdSchema.parse(randomUUID());
    const name = sanitizeFilename(file.name);
    const mimeType = file.type.trim() !== "" ? file.type.trim() : "application/octet-stream";
    const fileDir = join(attachmentsDir, id);
    const filePath = join(fileDir, name);
    const metaPath = join(attachmentsDir, `${id}.json`);

    await mkdir(fileDir, { recursive: true });
    await writeFile(filePath, buffer, { mode: 0o644 });

    const record: TurnAttachment = {
      id,
      name,
      mimeType,
      size: buffer.byteLength,
      path: filePath,
    };

    await writeFile(metaPath, JSON.stringify(record), { mode: 0o644 });
    uploaded.push({
      id: record.id,
      name: record.name,
      mimeType: record.mimeType,
      size: record.size,
    });
  }

  return uploaded;
}

export async function readSessionAttachment(
  sessionsDir: string,
  profileId: ProfileId,
  sessionId: SessionId,
  attachmentId: AttachmentId,
): Promise<TurnAttachment | undefined> {
  const attachmentsDir = sessionAttachmentsDir(sessionsDir, profileId, sessionId);
  const metaPath = join(attachmentsDir, `${attachmentId}.json`);
  let raw: string;

  try {
    raw = await readFile(metaPath, "utf8");
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }

    throw error;
  }

  const parsed = turnAttachmentSchema.safeParse(JSON.parse(raw));

  if (!parsed.success || !isWithinDir(attachmentsDir, parsed.data.path)) {
    return undefined;
  }

  return parsed.data;
}

export async function resolveSessionAttachments(
  sessionsDir: string,
  profileId: ProfileId,
  sessionId: SessionId,
  attachmentIds: readonly AttachmentId[],
): Promise<TurnAttachment[]> {
  const uniqueIds = [...new Set(attachmentIds)];
  const resolved: TurnAttachment[] = [];

  for (const attachmentId of uniqueIds) {
    const attachment = await readSessionAttachment(sessionsDir, profileId, sessionId, attachmentId);

    if (attachment === undefined) {
      throw new RpcError(400, `Attachment "${attachmentId}" was not found in this session.`);
    }

    resolved.push(attachment);
  }

  return resolved;
}

export async function removeSessionAttachments(
  sessionsDir: string,
  profileId: ProfileId,
  sessionId: SessionId,
): Promise<void> {
  await rm(sessionAttachmentsDir(sessionsDir, profileId, sessionId), {
    recursive: true,
    force: true,
  });
}
