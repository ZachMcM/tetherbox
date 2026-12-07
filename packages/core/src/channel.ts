import { z } from "zod";
import { botIdSchema, channelIdSchema, sessionIdSchema } from "./ids.ts";

export const channelProviderSchema = z.enum(["telegram", "sendblue"]);
export type ChannelProvider = z.infer<typeof channelProviderSchema>;

export const CHANNEL_PROVIDER_LABELS: Record<ChannelProvider, string> = {
  telegram: "Telegram",
  sendblue: "Sendblue",
};

/** A channel turn whose final text is exactly this sends nothing back to the sender. */
export const CHANNEL_SILENT_REPLY = "NO_REPLY";

export function channelWebhookPath<C extends string>(channelId: C): `/channels/${C}/webhook` {
  return `/channels/${channelId}/webhook`;
}

const E164_RE = /^\+[1-9]\d{6,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{1,20}$/;

export const e164PhoneSchema = z
  .string()
  .trim()
  .regex(E164_RE, "Use E.164 format, like +15551234567");

/** Telegram peers are numeric chat IDs. Sendblue peers are E.164 numbers or Apple Account emails. */
export function isValidPeerId(provider: ChannelProvider, peerId: string): boolean {
  switch (provider) {
    case "telegram":
      return TELEGRAM_CHAT_ID_RE.test(peerId);
    case "sendblue":
      return E164_RE.test(peerId) || EMAIL_RE.test(peerId);
    default: {
      const exhaustive: never = provider;

      return exhaustive;
    }
  }
}

export const channelPeerSchema = z.object({
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(80).nullable(),
});
export type ChannelPeer = z.infer<typeof channelPeerSchema>;

export const telegramCredentialsSchema = z.object({
  provider: z.literal("telegram"),
  botToken: z
    .string()
    .trim()
    .regex(/^\d+:[A-Za-z0-9_-]{30,}$/, "Paste the token BotFather gave you"),
});

export const sendblueCredentialsSchema = z.object({
  provider: z.literal("sendblue"),
  apiKeyId: z.string().trim().min(1),
  apiSecretKey: z.string().trim().min(1),
  fromNumber: e164PhoneSchema,
});

export const channelCredentialsSchema = z.discriminatedUnion("provider", [
  telegramCredentialsSchema,
  sendblueCredentialsSchema,
]);
export type ChannelCredentials = z.infer<typeof channelCredentialsSchema>;

export const CHANNEL_INBOX_RESET_HOURS = [4, 12, 24, 72] as const;
export const DEFAULT_CHANNEL_INBOX_RESET_HOURS = 12;
export const channelInboxResetHoursSchema = z
  .int()
  .refine((hours) => (CHANNEL_INBOX_RESET_HOURS as readonly number[]).includes(hours));

export const channelRecordSchema = z.object({
  id: channelIdSchema,
  provider: channelProviderSchema,
  name: z.string().min(1),
  botId: botIdSchema,
  account: z.string().nullable(),
  allowedPeers: z.array(channelPeerSchema),
  inboxResetHours: channelInboxResetHoursSchema,
  enabled: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ChannelRecord = z.infer<typeof channelRecordSchema>;

export const channelStatusSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("disabled") }),
  z.object({ kind: z.literal("starting") }),
  z.object({ kind: z.literal("connected"), transport: z.enum(["webhook", "polling"]) }),
  z.object({ kind: z.literal("needs_public_url") }),
  z.object({ kind: z.literal("error"), message: z.string() }),
]);
export type ChannelStatus = z.infer<typeof channelStatusSchema>;

export const channelInboxSchema = z.object({
  peer: channelPeerSchema,
  sessionId: sessionIdSchema,
  lastMessageAt: z.iso.datetime(),
});
export type ChannelInbox = z.infer<typeof channelInboxSchema>;

export const blockedSenderSchema = z.object({
  peer: channelPeerSchema,
  lastSeenAt: z.iso.datetime(),
});
export type BlockedSender = z.infer<typeof blockedSenderSchema>;

export const channelDetailSchema = channelRecordSchema.extend({
  status: channelStatusSchema,
  webhookUrl: z.string().nullable(),
  inboxes: z.array(channelInboxSchema),
  blockedSenders: z.array(blockedSenderSchema),
});
export type ChannelDetail = z.infer<typeof channelDetailSchema>;

const channelNameSchema = z.string().trim().min(1).max(60);

export const createChannelInputSchema = z.object({
  name: channelNameSchema,
  botId: botIdSchema,
  credentials: channelCredentialsSchema,
  allowedPeers: z.array(channelPeerSchema).max(50).default([]),
});
export type CreateChannelInput = z.input<typeof createChannelInputSchema>;

export const updateChannelInputSchema = z.object({
  name: channelNameSchema.optional(),
  botId: botIdSchema.optional(),
  allowedPeers: z.array(channelPeerSchema).max(50).optional(),
  inboxResetHours: channelInboxResetHoursSchema.optional(),
  enabled: z.boolean().optional(),
  credentials: channelCredentialsSchema.optional(),
});
export type UpdateChannelInput = z.infer<typeof updateChannelInputSchema>;
