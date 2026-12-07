import { timingSafeEqual } from "node:crypto";
import type { ChannelPeer, ChannelStatus } from "@tetherbox/core";
import type { z } from "zod";

export interface InboundMessage {
  /** Provider message ID, used to drop redelivered webhooks. */
  messageId: string;
  peer: ChannelPeer;
  text: string;
  media: InboundMedia[];
}

export type InboundMedia =
  | { kind: "download"; fetch: () => Promise<File | undefined> }
  | { kind: "unsupported"; description: string };

export type WebhookResult = { kind: "rejected" } | { kind: "accepted"; messages: InboundMessage[] };

export interface ConnectorContext {
  /** Public base URL from Tailscale Funnel, or undefined when Funnel is off. */
  publicUrl: string | undefined;
  /** Full public URL for this channel's webhook, or undefined when Funnel is off. */
  webhookUrl: string | undefined;
  onMessage(message: InboundMessage): void;
}

/**
 * One provider connection. The manager calls `sync` on start and whenever the public URL may have
 * changed, so a connector can switch between webhook and polling transports.
 */
export interface ChannelConnector {
  /** Display name of the connected account, like a Telegram bot username or a Sendblue line. */
  readonly account: string | null;
  readonly maxMessageChars: number;
  sync(context: ConnectorContext): Promise<ChannelStatus>;
  stop(): Promise<void>;
  /** Removes provider-side registrations when the channel is deleted. */
  unregister(webhookUrl: string | undefined): Promise<void>;
  handleWebhook(headers: Headers, body: Buffer): WebhookResult;
  send(peerId: string, text: string): Promise<void>;
  /** Shows a typing indicator until the returned function is called. */
  startTyping(peerId: string): () => void;
}

export const PROVIDER_REQUEST_TIMEOUT_MS = 30_000;

export class ChannelApiError extends Error {}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  return left.length === right.length && timingSafeEqual(left, right);
}

export function parseJsonBody<T>(body: Buffer, schema: z.ZodType<T>): T | undefined {
  try {
    const parsed = schema.safeParse(JSON.parse(body.toString("utf8")));

    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
