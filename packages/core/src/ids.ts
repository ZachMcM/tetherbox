import { z } from "zod";

const slug = /^[a-z0-9][a-z0-9-]{0,62}$/;

export const profileIdSchema = z.string().regex(slug).brand<"ProfileId">();
export type ProfileId = z.infer<typeof profileIdSchema>;

export const entryNameSchema = z.string().regex(slug).brand<"EntryName">();
export type EntryName = z.infer<typeof entryNameSchema>;

export const sessionIdSchema = z.uuid().brand<"SessionId">();
export type SessionId = z.infer<typeof sessionIdSchema>;

export const runIdSchema = z.uuid().brand<"RunId">();
export type RunId = z.infer<typeof runIdSchema>;

export const browserSignInIdSchema = z.uuid().brand<"BrowserSignInId">();
export type BrowserSignInId = z.infer<typeof browserSignInIdSchema>;

export const attachmentIdSchema = z.uuid().brand<"AttachmentId">();
export type AttachmentId = z.infer<typeof attachmentIdSchema>;

export const SECRET_KEY_MAX_LENGTH = 128;

export const secretKeySchema = z
  .string()
  .max(SECRET_KEY_MAX_LENGTH)
  .regex(/^[A-Z][A-Z0-9_]*$/)
  .brand<"SecretKey">();
export type SecretKey = z.infer<typeof secretKeySchema>;
