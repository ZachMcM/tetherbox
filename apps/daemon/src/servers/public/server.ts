import {
  RpcError,
  botIdSchema,
  channelIdSchema,
  channelWebhookPath,
  entryNameSchema,
  webhookPath,
  type SessionId,
} from "@tetherbox/core";
import { Hono } from "hono";
import type { BotRegistry } from "../../bots/registry.ts";
import type { ChannelManager } from "../../channels/manager.ts";
import type { SecretStore } from "../../credentials/secret-store.ts";
import type { TurnRunner } from "../../sessions/turns.ts";
import {
  DEFAULT_DEDUPE_MAX_ENTRIES,
  DEFAULT_DEDUPE_TTL_MS,
  DEFAULT_GLOBAL_RATE_LIMIT,
  DEFAULT_MAX_TRACKED_HOOKS,
  DEFAULT_MAX_WEBHOOK_BODY_BYTES,
  DEFAULT_PER_HOOK_RATE_LIMIT,
  DeliveryDedupeCache,
  WebhookRateLimiter,
  checkRawBodySize,
  computeDeliveryDedupeKeys,
  hasOversizedContentLength,
  readRawBody,
  type RateLimitRule,
} from "./limits.ts";
import { parseHmacSha256Signature, verifyWebhook } from "./webhook-verify.ts";

const utf8Decoder = new TextDecoder("utf-8");

export interface PublicServerOptions {
  maxBodyBytes?: number;
  dedupeTtlMs?: number;
  dedupeMaxEntries?: number;
  perHookRateLimit?: RateLimitRule;
  globalRateLimit?: RateLimitRule;
  maxTrackedHooks?: number;
  now?: () => number;
}

export interface PublicServerDeps {
  registry: Pick<BotRegistry, "get">;
  secrets: Pick<SecretStore, "get">;
  turns: Pick<TurnRunner, "enqueue">;
  channels?: Pick<ChannelManager, "handleWebhook">;
  options?: PublicServerOptions;
}

function parseBody(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

/**
 * Served on localhost and exposed through Tailscale Funnel. Everything here is reachable from the
 * internet, so routes only accept input that can be verified.
 */
export function createPublicServer({
  registry,
  secrets,
  turns,
  channels,
  options,
}: PublicServerDeps) {
  const now = options?.now ?? Date.now;
  const maxBodyBytes = options?.maxBodyBytes ?? DEFAULT_MAX_WEBHOOK_BODY_BYTES;
  const dedupeCache = new DeliveryDedupeCache({
    ttlMs: options?.dedupeTtlMs ?? DEFAULT_DEDUPE_TTL_MS,
    maxEntries: options?.dedupeMaxEntries ?? DEFAULT_DEDUPE_MAX_ENTRIES,
  });
  const rateLimiter = new WebhookRateLimiter(
    {
      perHook: options?.perHookRateLimit ?? DEFAULT_PER_HOOK_RATE_LIMIT,
      global: options?.globalRateLimit ?? DEFAULT_GLOBAL_RATE_LIMIT,
      maxTrackedHooks: options?.maxTrackedHooks ?? DEFAULT_MAX_TRACKED_HOOKS,
    },
    now(),
  );

  return new Hono()
    .get("/health", (c) => c.json({ ok: true }))
    .post(channelWebhookPath(":channelId"), async (c) => {
      const channelId = channelIdSchema.safeParse(c.req.param("channelId"));
      const readResult = await readRawBody(c.req.raw, maxBodyBytes);

      if (readResult.kind === "too_large") {
        return c.json({ error: "payload too large" }, 413);
      }

      if (!channelId.success || channels === undefined) {
        return c.json({ error: "not found" }, 404);
      }

      const timestamp = now();
      const rateKey = `channel\0${channelId.data}`;
      const rateLimit = rateLimiter.check(rateKey, timestamp);

      if (!rateLimit.allowed) {
        return c.json({ error: "too many requests" }, 429, {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        });
      }

      const outcome = channels.handleWebhook(channelId.data, c.req.raw.headers, readResult.body);

      if (outcome === "not_found") {
        return c.json({ error: "not found" }, 404);
      }

      rateLimiter.record(rateKey, timestamp);

      return c.json({ ok: true }, 200);
    })
    .post(webhookPath(":botId", ":name"), async (c) => {
      if (hasOversizedContentLength(c.req.raw, maxBodyBytes)) {
        await c.req.raw.body?.cancel().catch(() => undefined);

        return c.json({ error: "payload too large" }, 413);
      }

      const botId = botIdSchema.safeParse(c.req.param("botId"));
      const name = entryNameSchema.safeParse(c.req.param("name"));
      const bot = botId.success ? registry.get(botId.data) : undefined;
      const hook = name.success ? bot?.webhooks.get(name.data) : undefined;
      const parsedSignature =
        hook?.verify.kind === "hmac-sha256"
          ? parseHmacSha256Signature(c.req.raw.headers.get(hook.verify.header))
          : undefined;

      if (
        bot === undefined ||
        hook === undefined ||
        !name.success ||
        (hook.verify.kind === "hmac-sha256" && parsedSignature === undefined)
      ) {
        const sizeCheck = await checkRawBodySize(c.req.raw, maxBodyBytes);

        if (sizeCheck.kind === "too_large") {
          return c.json({ error: "payload too large" }, 413);
        }

        return c.json({ error: "not found" }, 404);
      }

      const readResult = await readRawBody(c.req.raw, maxBodyBytes);

      if (readResult.kind === "too_large") {
        return c.json({ error: "payload too large" }, 413);
      }

      const rawBody = readResult.body;

      if (!(await verifyWebhook(hook.verify, c.req.raw.headers, rawBody, secrets))) {
        return c.json({ error: "not found" }, 404);
      }

      const timestamp = now();
      const canonicalSignature = parsedSignature?.toString("hex") ?? "";
      const dedupeKeys = computeDeliveryDedupeKeys({
        botId: bot.id,
        hookName: name.data,
        canonicalSignature,
        headers: c.req.raw.headers,
        body: rawBody,
      });

      if (dedupeKeys.some((key) => dedupeCache.has(key, timestamp))) {
        return c.json({ accepted: true, duplicate: true }, 202);
      }

      const hookKey = `${bot.id}\0${name.data}`;
      const rateLimit = rateLimiter.check(hookKey, timestamp);

      if (!rateLimit.allowed) {
        return c.json({ error: "too many requests" }, 429, {
          "Retry-After": String(rateLimit.retryAfterSeconds),
        });
      }

      let sessionId: SessionId;

      try {
        ({ sessionId } = turns.enqueue(bot.id, {
          kind: "webhook",
          hook: name.data,
          prompt: hook.prompt,
          payload: parseBody(utf8Decoder.decode(rawBody)),
        }));
      } catch (error) {
        if (error instanceof RpcError && error.status === 409) {
          return c.json({ error: "service unavailable" }, 503);
        }

        throw error;
      }

      for (const key of dedupeKeys) {
        dedupeCache.add(key, timestamp);
      }

      rateLimiter.record(hookKey, timestamp);

      return c.json({ accepted: true, sessionId }, 202);
    });
}
