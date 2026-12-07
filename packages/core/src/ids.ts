import { z } from "zod";

const slug = /^[a-z0-9][a-z0-9-]{0,62}$/;

export const botIdSchema = z.string().regex(slug).brand<"BotId">();
export type BotId = z.infer<typeof botIdSchema>;

export const entryNameSchema = z.string().regex(slug).brand<"EntryName">();
export type EntryName = z.infer<typeof entryNameSchema>;

export const sessionIdSchema = z.uuid().brand<"SessionId">();
export type SessionId = z.infer<typeof sessionIdSchema>;

export const runIdSchema = z.uuid().brand<"RunId">();
export type RunId = z.infer<typeof runIdSchema>;

export const channelIdSchema = z.uuid().brand<"ChannelId">();
export type ChannelId = z.infer<typeof channelIdSchema>;

export const attachmentIdSchema = z.uuid().brand<"AttachmentId">();
export type AttachmentId = z.infer<typeof attachmentIdSchema>;

export const SECRET_KEY_MAX_LENGTH = 128;

export const secretKeySchema = z
  .string()
  .max(SECRET_KEY_MAX_LENGTH)
  .regex(/^[A-Z][A-Z0-9_]*$/)
  .brand<"SecretKey">();
export type SecretKey = z.infer<typeof secretKeySchema>;
