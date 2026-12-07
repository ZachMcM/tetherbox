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

const API_BASE = "https://api.sendblue.com";
const SECRET_HEADER = "sb-signing-secret";
const MAX_MESSAGE_CHARS = 18_000;

const webhookEntrySchema = z.union([
  z.string(),
  z.object({ url: z.string(), secret: z.string().nullish() }),
]);
const webhookListSchema = z.object({
  webhooks: z.object({ receive: z.array(webhookEntrySchema).default([]) }).loose(),
});

const inboundSchema = z.object({
  message_handle: z.string(),
  content: z.string().nullish(),
  is_outbound: z.boolean(),
  status: z.string().nullish(),
  number: z.string().nullish(),
  from_number: z.string().nullish(),
  sendblue_number: z.string().nullish(),
  media_url: z.string().nullish(),
  group_id: z.string().nullish(),
});

type SendblueInbound = z.infer<typeof inboundSchema>;

export interface SendblueCredentials {
  apiKeyId: string;
  apiSecretKey: string;
  fromNumber: string;
  webhookSecret: string;
}

export class SendblueConnector implements ChannelConnector {
  readonly account: string;
  readonly maxMessageChars = MAX_MESSAGE_CHARS;
  readonly #credentials: SendblueCredentials;
  #registeredUrl: string | undefined;

  private constructor(credentials: SendblueCredentials) {
    this.#credentials = credentials;
    this.account = credentials.fromNumber;
  }

  /** Checks the API keys by listing the account's webhooks before returning a connector. */
  static async connect(credentials: SendblueCredentials): Promise<SendblueConnector> {
    const connector = new SendblueConnector(credentials);

    await connector.#listReceiveWebhooks();

    return connector;
  }

  async sync(context: ConnectorContext): Promise<ChannelStatus> {
    if (context.webhookUrl === undefined) {
      return { kind: "needs_public_url" };
    }

    if (this.#registeredUrl !== context.webhookUrl) {
      await this.#registerWebhook(context.webhookUrl);
      this.#registeredUrl = context.webhookUrl;
    }

    return { kind: "connected", transport: "webhook" };
  }

  async stop(): Promise<void> {
    this.#registeredUrl = undefined;
  }

  async unregister(webhookUrl: string | undefined): Promise<void> {
    const url = this.#registeredUrl ?? webhookUrl;

    await this.stop();

    if (url !== undefined) {
      await this.#call("DELETE", "/api/account/webhooks", { webhooks: [url], type: "receive" });
    }
  }

  handleWebhook(headers: Headers, body: Buffer): WebhookResult {
    const received = headers.get(SECRET_HEADER);

    if (received === null || !safeEqual(received, this.#credentials.webhookSecret)) {
      return { kind: "rejected" };
    }

    const payload = parseJsonBody(body, inboundSchema);
    const message = payload === undefined ? undefined : this.#toInbound(payload);

    return { kind: "accepted", messages: message === undefined ? [] : [message] };
  }

  async send(peerId: string, text: string): Promise<void> {
    await this.#call("POST", "/api/send-message", {
      number: peerId,
      from_number: this.#credentials.fromNumber,
      content: text,
    });
  }

  startTyping(peerId: string): () => void {
    const indicate = (state: "start" | "stop") => {
      this.#call("POST", "/api/send-typing-indicator", {
        number: peerId,
        from_number: this.#credentials.fromNumber,
        state,
      }).catch(() => undefined);
    };

    indicate("start");

    return () => indicate("stop");
  }

  #toInbound(payload: SendblueInbound): InboundMessage | undefined {
    const peerId = payload.from_number ?? payload.number;
    const isOtherLine =
      payload.sendblue_number != null && payload.sendblue_number !== this.#credentials.fromNumber;

    if (
      payload.is_outbound ||
      payload.status !== "RECEIVED" ||
      (payload.group_id ?? "") !== "" ||
      isOtherLine ||
      peerId == null ||
      peerId === ""
    ) {
      return undefined;
    }

    return {
      messageId: payload.message_handle,
      peer: { id: peerId, name: null },
      text: payload.content ?? "",
      media: mediaFrom(payload.media_url),
    };
  }

  async #listReceiveWebhooks() {
    return webhookListSchema.parse(await this.#call("GET", "/api/account/webhooks")).webhooks
      .receive;
  }

  async #registerWebhook(url: string): Promise<void> {
    const existing = (await this.#listReceiveWebhooks()).find(
      (entry) => (typeof entry === "string" ? entry : entry.url) === url,
    );

    if (
      existing !== undefined &&
      typeof existing !== "string" &&
      existing.secret === this.#credentials.webhookSecret
    ) {
      return;
    }

    if (existing !== undefined) {
      await this.#call("DELETE", "/api/account/webhooks", { webhooks: [url], type: "receive" });
    }

    await this.#call("POST", "/api/account/webhooks", {
      type: "receive",
      webhooks: [
        {
          url,
          secret: this.#credentials.webhookSecret,
          sendblue_numbers: [this.#credentials.fromNumber],
        },
      ],
    });
  }

  async #call(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<unknown> {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        "sb-api-key-id": this.#credentials.apiKeyId,
        "sb-api-secret-key": this.#credentials.apiSecretKey,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
    });
    const json: unknown = await response.json().catch(() => undefined);

    if (!response.ok) {
      throw new ChannelApiError(
        `Sendblue ${method} ${path}: ${errorMessage(json, response.status)}`,
      );
    }

    return json;
  }
}

function mediaFrom(mediaUrl: string | null | undefined): InboundMedia[] {
  if (mediaUrl == null || !mediaUrl.startsWith("https://")) {
    return [];
  }

  return [
    {
      kind: "download",
      fetch: async () => {
        const response = await fetch(mediaUrl);
        const size = Number(response.headers.get("content-length") ?? "0");

        if (!response.ok || size > MAX_ATTACHMENT_BYTES) {
          return undefined;
        }

        const bytes = await response.arrayBuffer();

        if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
          return undefined;
        }

        const name = new URL(mediaUrl).pathname.split("/").at(-1) || "attachment";
        const type = response.headers.get("content-type") ?? "application/octet-stream";

        return new File([Buffer.from(bytes)], name, { type: type.split(";")[0]?.trim() ?? type });
      },
    },
  ];
}

const errorBodySchema = z.object({
  error_message: z.string().nullish(),
  message: z.string().nullish(),
});

function errorMessage(json: unknown, status: number): string {
  const parsed = errorBodySchema.safeParse(json);
  const message = parsed.success ? (parsed.data.error_message ?? parsed.data.message) : undefined;

  return message ?? `HTTP ${status}`;
}
