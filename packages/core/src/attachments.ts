import { z } from "zod";
import { attachmentIdSchema, type AttachmentId } from "./ids.ts";

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 10;

const PROMPT_IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

export function isPromptImageMimeType(mimeType: string): boolean {
  return PROMPT_IMAGE_MIME_TYPES.has(mimeType);
}

export const uploadedAttachmentSchema = z.object({
  id: attachmentIdSchema,
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(255),
  size: z.int().nonnegative().max(MAX_ATTACHMENT_BYTES),
});
export type UploadedAttachment = z.infer<typeof uploadedAttachmentSchema>;

export const turnAttachmentSchema = uploadedAttachmentSchema.extend({
  path: z.string().min(1),
});
export type TurnAttachment = z.infer<typeof turnAttachmentSchema>;

export function formatAttachmentSize(bytes: number): string {
  const kilobytes = bytes / 1024;

  return kilobytes >= 1024
    ? `${(kilobytes / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(kilobytes))} KB`;
}

const ATTACHED_FILES_HEADER = "Attached files:";
const ATTACHED_FILES_SECTION = /(?:^|\n\n)Attached files:\n((?:- [^\n]+(?:\n|$))+)$/;
const ATTACHED_FILE_LINE = /^- (.+\/([^/]+)\/([^/]+)) \(([^,()]+), ([^()]+)\)$/;

export interface AttachedFile {
  id: AttachmentId;
  name: string;
  mimeType: string;
  sizeLabel: string;
}

export function formatAttachedFiles(attachments: readonly TurnAttachment[]): string {
  const lines = attachments.map(
    (attachment) =>
      `- ${attachment.path} (${attachment.mimeType}, ${formatAttachmentSize(attachment.size)})`,
  );

  return [ATTACHED_FILES_HEADER, ...lines].join("\n");
}

function parseAttachedFileLine(line: string): AttachedFile | undefined {
  const match = ATTACHED_FILE_LINE.exec(line);
  const id = attachmentIdSchema.safeParse(match?.[2]);

  const [, , , name, mimeType, sizeLabel] = match ?? [];

  if (!id.success || name === undefined || mimeType === undefined || sizeLabel === undefined) {
    return undefined;
  }

  return { id: id.data, name, mimeType, sizeLabel };
}

export function parseAttachedFiles(prompt: string): { text: string; files: AttachedFile[] } {
  const section = ATTACHED_FILES_SECTION.exec(prompt);

  if (section?.[1] === undefined) {
    return { text: prompt, files: [] };
  }

  const files: AttachedFile[] = [];

  for (const line of section[1].trimEnd().split("\n")) {
    const file = parseAttachedFileLine(line);

    if (file === undefined) {
      return { text: prompt, files: [] };
    }

    files.push(file);
  }

  return { text: prompt.slice(0, section.index), files };
}
