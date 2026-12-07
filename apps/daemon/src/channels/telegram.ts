import { MAX_ATTACHMENT_BYTES, type ChannelStatus } from "@tetherbox/core";
import { z } from "zod";
import {
  ChannelApiError,
  parseJsonBody,
  PROVIDER_REQUEST_TIMEOUT_MS,
  safeEqual,
  type ChannelConnector,
  type ConnectorContext,
  type InboundMedia,
  type InboundMessage,
  type WebhookResult,
} from "./connector.ts";

const API_BASE = "https://api.telegram.org";
const SECRET_HEADER = "x-telegram-bot-api-secret-token";
const POLL_TIMEOUT_SECONDS = 25;
const POLL_RETRY_MS = 5_000;
const TYPING_REFRESH_MS = 4_500;
const MAX_MESSAGE_CHARS = 4096;

const apiResponseSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), result: z.unknown() }),
  z.object({ ok: z.literal(false), description: z.string().default("Telegram API error") }),
]);

const botUserSchema = z.object({ id: z.number(), username: z.string().optional() });

const fileRefSchema = z.object({
  file_id: z.string(),
  file_size: z.number().optional(),
});

const telegramMessageSchema = z.object({
  message_id: z.number(),
  chat: z.object({ id: z.number(), type: z.string() }),
  from: z
    .object({
      first_name: z.string(),
      last_name: z.string().optional(),
      username: z.string().optional(),
    })
    .optional(),
  text: z.string().optional(),
  caption: z.string().optional(),
  photo: z.array(fileRefSchema).optional(),
  document: fileRefSchema
    .extend({ file_name: z.string().optional(), mime_type: z.string().optional() })
    .optional(),
  voice: z.unknown().optional(),
  audio: z.unknown().optional(),
  video: z.unknown().optional(),
  sticker: z.unknown().optional(),
});

type TelegramMessage = z.infer<typeof telegramMessageSchema>;

const updateSchema = z.object({
  update_id: z.number(),
  message: telegramMessageSchema.optional(),
});

type TelegramUpdate = z.infer<typeof updateSchema>;

const fileSchema = z.object({ file_path: z.string().optional() });

type Transport = { kind: "webhook"; url: string } | { kind: "polling"; stop: AbortController };

export interface TelegramCredentials {
  botToken: string;
  webhookSecret: string;
}

export class TelegramConnector implements ChannelConnector {
  readonly account: string | null;
  readonly maxMessageChars = MAX_MESSAGE_CHARS;
  readonly #credentials: TelegramCredentials;
  #transport: Transport | undefined;
  #onMessage: ((message: InboundMessage) => void) | undefined;

  private constructor(credentials: TelegramCredentials, username: string | undefined) {
    this.#credentials = credentials;
    this.account = username === undefined ? null : `@${username}`;
  }

  /** Validates the token with `getMe` before returning a connector. */
  static async connect(credentials: TelegramCredentials): Promise<TelegramConnector> {
    const me = botUserSchema.parse(await callApi(credentials.botToken, "getMe", {}));

    return new TelegramConnector(credentials, me.username);
  }

  async sync(context: ConnectorContext): Promise<ChannelStatus> {
    this.#onMessage = context.onMessage;

    if (context.webhookUrl !== undefined) {
      if (this.#transport?.kind !== "webhook" || this.#transport.url !== context.webhookUrl) {
        this.#stopPolling();
        const transport: Transport = { kind: "webhook", url: context.webhookUrl };

        this.#transport = transport;

        try {
          await this.#call("setWebhook", {
            url: context.webhookUrl,
            secret_token: this.#credentials.webhookSecret,
            allowed_updates: ["message"],
            drop_pending_updates: false,
          });
        } catch (error) {
          if (this.#transport === transport) {
            this.#transport = undefined;
          }

          throw error;
        }
      }

      return { kind: "connected", transport: "webhook" };
    }

    if (this.#transport?.kind !== "polling") {
      const transport: Transport = { kind: "polling", stop: new AbortController() };

      this.#transport = transport;

      try {
        await this.#call("deleteWebhook", { drop_pending_updates: false });
      } catch (error) {
        if (this.#transport === transport) {
          this.#transport = undefined;
        }

        throw error;
      }

      if (!transport.stop.signal.aborted) {
        void this.#poll(transport.stop.signal);
      }
    }

    return { kind: "connected", transport: "polling" };
  }

  async stop(): Promise<void> {
    this.#stopPolling();
    this.#transport = undefined;
    this.#onMessage = undefined;
  }

  async unregister(): Promise<void> {
    await this.stop();
    await this.#call("deleteWebhook", { drop_pending_updates: true });
  }

  handleWebhook(headers: Headers, body: Buffer): WebhookResult {
    const received = headers.get(SECRET_HEADER);

    if (received === null || !safeEqual(received, this.#credentials.webhookSecret)) {
      return { kind: "rejected" };
    }

    const update = parseJsonBody(body, updateSchema);
    const message = update === undefined ? undefined : this.#toInbound(update);

    return { kind: "accepted", messages: message === undefined ? [] : [message] };
  }

  async send(peerId: string, text: string): Promise<void> {
    await this.#call("sendMessage", { chat_id: peerId, text });
  }

  startTyping(peerId: string): () => void {
    const ping = () => {
      this.#call("sendChatAction", { chat_id: peerId, action: "typing" }).catch(() => undefined);
    };

    ping();
    const timer = setInterval(ping, TYPING_REFRESH_MS);

    return () => clearInterval(timer);
  }

  #stopPolling(): void {
    if (this.#transport?.kind === "polling") {
      this.#transport.stop.abort();
    }
  }

  async #poll(signal: AbortSignal): Promise<void> {
    let offset = 0;

    while (!signal.aborted) {
      try {
        const updates = z
          .array(updateSchema)
          .parse(
            await callApi(
              this.#credentials.botToken,
              "getUpdates",
              { offset, timeout: POLL_TIMEOUT_SECONDS, allowed_updates: ["message"] },
              signal,
            ),
          );

        for (const update of updates) {
          offset = update.update_id + 1;
          const message = this.#toInbound(update);

          if (message !== undefined) {
            this.#onMessage?.(message);
          }
        }
      } catch (error) {
        if (signal.aborted) {
          return;
        }

        console.warn("telegram getUpdates failed", error instanceof Error ? error.message : error);
        await sleep(POLL_RETRY_MS, signal);
      }
    }
  }

  #toInbound(update: TelegramUpdate): InboundMessage | undefined {
    const message = update.message;

    if (message === undefined || message.chat.type !== "private") {
      return undefined;
    }

    return {
      messageId: String(update.update_id),
      peer: { id: String(message.chat.id), name: senderName(message) },
      text: message.text ?? message.caption ?? "",
      media: this.#media(message),
    };
  }

  #media(message: TelegramMessage): InboundMedia[] {
    const media: InboundMedia[] = [];
    const photo = message.photo?.at(-1);

    if (photo !== undefined) {
      media.push(this.#download(photo.file_id, `photo-${message.message_id}.jpg`, "image/jpeg"));
    }

    if (message.document !== undefined) {
      const { file_id, file_name, mime_type, file_size } = message.document;

      media.push(
        file_size !== undefined && file_size > MAX_ATTACHMENT_BYTES
          ? { kind: "unsupported", description: `${file_name ?? "a file"} (too large)` }
          : this.#download(
              file_id,
              file_name ?? `file-${message.message_id}`,
              mime_type ?? "application/octet-stream",
            ),
      );
    }

    for (const kind of ["voice", "audio", "video", "sticker"] as const) {
      if (message[kind] !== undefined) {
        media.push({ kind: "unsupported", description: `a ${kind} message` });
      }
    }

    return media;
  }

  #download(fileId: string, name: string, mimeType: string): InboundMedia {
    return {
      kind: "download",
      fetch: async () => {
        const file = fileSchema.parse(await this.#call("getFile", { file_id: fileId }));

        if (file.file_path === undefined) {
          return undefined;
        }

        const response = await fetch(
          `${API_BASE}/file/bot${this.#credentials.botToken}/${file.file_path}`,
        );

        if (!response.ok) {
          return undefined;
        }

        return new File([Buffer.from(await response.arrayBuffer())], name, { type: mimeType });
      },
    };
  }

  #call(method: string, body: Record<string, unknown>): Promise<unknown> {
    return callApi(this.#credentials.botToken, method, body);
  }
}

function senderName(message: TelegramMessage): string | null {
  const from = message.from;

  if (from === undefined) {
    return null;
  }

  return [from.first_name, from.last_name].filter((part) => part !== undefined).join(" ");
}

async function callApi(
  botToken: string,
  method: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetch(`${API_BASE}/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
  });
  const parsed = apiResponseSchema.safeParse(await response.json().catch(() => undefined));

  if (!parsed.success) {
    throw new ChannelApiError(`Telegram ${method} returned HTTP ${response.status}`);
  }

  if (!parsed.data.ok) {
    throw new ChannelApiError(`Telegram ${method}: ${parsed.data.description}`);
  }

  return parsed.data.result;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);

    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
