import { createHash } from "node:crypto";

export const DEFAULT_MAX_WEBHOOK_BODY_BYTES = 1024 * 1024;
export const DEFAULT_DEDUPE_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_DEDUPE_MAX_ENTRIES = 10_000;
export const DEFAULT_PER_HOOK_RATE_LIMIT: RateLimitRule = {
  maxRequests: 30,
  windowMs: 60_000,
};
export const DEFAULT_GLOBAL_RATE_LIMIT: RateLimitRule = {
  maxRequests: 120,
  windowMs: 60_000,
};
export const DEFAULT_MAX_TRACKED_HOOKS = 1_000;

const DELIVERY_ID_HEADERS = [
  "x-github-delivery",
  "linear-delivery",
  "request-id",
  "webhook-id",
  "svix-id",
  "x-delivery-id",
  "x-webhook-id",
] as const;

export function hasOversizedContentLength(request: Request, maxBytes: number): boolean {
  const contentLength = request.headers.get("content-length");

  if (contentLength === null) {
    return false;
  }

  const trimmed = contentLength.trim();

  return /^\d+$/.test(trimmed) && Number(trimmed) > maxBytes;
}

export type ReadRawBodyResult = { kind: "ok"; body: Buffer } | { kind: "too_large" };
export type CheckBodySizeResult = { kind: "ok" } | { kind: "too_large" };

export async function checkRawBodySize(
  request: Request,
  maxBytes: number,
): Promise<CheckBodySizeResult> {
  if (hasOversizedContentLength(request, maxBytes)) {
    await request.body?.cancel().catch(() => undefined);

    return { kind: "too_large" };
  }

  if (request.body === null) {
    return { kind: "ok" };
  }

  const reader = request.body.getReader();
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);

        return { kind: "too_large" };
      }
    }
  } finally {
    reader.releaseLock();
  }

  return { kind: "ok" };
}

export async function readRawBody(request: Request, maxBytes: number): Promise<ReadRawBodyResult> {
  if (hasOversizedContentLength(request, maxBytes)) {
    await request.body?.cancel().catch(() => undefined);

    return { kind: "too_large" };
  }

  if (request.body === null) {
    return { kind: "ok", body: Buffer.alloc(0) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);

        return { kind: "too_large" };
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { kind: "ok", body: Buffer.concat(chunks, totalBytes) };
}

export function computeDeliveryDedupeKeys({
  botId,
  hookName,
  canonicalSignature,
  headers,
  body,
}: {
  botId: string;
  hookName: string;
  canonicalSignature: string;
  headers: Headers;
  body: Uint8Array;
}): string[] {
  const keys: string[] = [];

  for (const headerName of DELIVERY_ID_HEADERS) {
    const value = headers.get(headerName)?.trim();

    if (value !== undefined && value !== "") {
      const idHash = createHash("sha256");

      idHash.update(botId);
      idHash.update("\0");
      idHash.update(hookName);
      idHash.update("\0id\0");
      idHash.update(headerName);
      idHash.update("\0");
      idHash.update(value);
      keys.push(idHash.digest("hex"));
      break;
    }
  }

  const bodyHash = createHash("sha256");

  bodyHash.update(botId);
  bodyHash.update("\0");
  bodyHash.update(hookName);
  bodyHash.update("\0body\0");
  bodyHash.update(canonicalSignature);
  bodyHash.update("\0");
  bodyHash.update(body);
  keys.push(bodyHash.digest("hex"));

  return keys;
}

export interface DeliveryDedupeOptions {
  ttlMs: number;
  maxEntries: number;
}

export class DeliveryDedupeCache {
  readonly #ttlMs: number;
  readonly #maxEntries: number;
  readonly #entries = new Map<string, number>();

  constructor(options: DeliveryDedupeOptions) {
    this.#ttlMs = options.ttlMs;
    this.#maxEntries = options.maxEntries;
  }

  has(key: string, now: number): boolean {
    const expiresAt = this.#entries.get(key);

    if (expiresAt === undefined) {
      return false;
    }

    if (expiresAt <= now) {
      this.#entries.delete(key);

      return false;
    }

    return true;
  }

  add(key: string, now: number): void {
    this.#pruneExpired(now);
    this.#entries.delete(key);

    while (this.#entries.size >= this.#maxEntries) {
      const oldest = this.#entries.keys().next().value;

      if (oldest === undefined) {
        break;
      }

      this.#entries.delete(oldest);
    }

    this.#entries.set(key, now + this.#ttlMs);
  }

  #pruneExpired(now: number): void {
    for (const [key, expiresAt] of this.#entries) {
      if (expiresAt > now) {
        break;
      }

      this.#entries.delete(key);
    }
  }
}

export interface RateLimitRule {
  maxRequests: number;
  windowMs: number;
}

export interface WebhookRateLimiterOptions {
  perHook: RateLimitRule;
  global: RateLimitRule;
  maxTrackedHooks: number;
}

interface TokenBucket {
  tokens: number;
  lastRefillMs: number;
}

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

function refillBucket(bucket: TokenBucket, rule: RateLimitRule, now: number): TokenBucket {
  if (now <= bucket.lastRefillMs) {
    return bucket;
  }

  const elapsed = now - bucket.lastRefillMs;
  const refilled = (elapsed / rule.windowMs) * rule.maxRequests;

  return {
    tokens: Math.min(rule.maxRequests, bucket.tokens + refilled),
    lastRefillMs: now,
  };
}

function retryAfterSecondsFor(bucket: TokenBucket, rule: RateLimitRule): number {
  const deficit = Math.max(0, 1 - bucket.tokens);
  const retryAfterMs = (deficit / rule.maxRequests) * rule.windowMs;

  return Math.max(1, Math.ceil(retryAfterMs / 1000));
}

export class WebhookRateLimiter {
  readonly #perHook: RateLimitRule;
  readonly #global: RateLimitRule;
  readonly #maxTrackedHooks: number;
  readonly #hookBuckets = new Map<string, TokenBucket>();
  #globalBucket: TokenBucket;

  constructor(options: WebhookRateLimiterOptions, now: number) {
    this.#perHook = options.perHook;
    this.#global = options.global;
    this.#maxTrackedHooks = options.maxTrackedHooks;
    this.#globalBucket = { tokens: options.global.maxRequests, lastRefillMs: now };
  }

  check(hookKey: string, now: number): RateLimitDecision {
    const globalBucket = refillBucket(this.#globalBucket, this.#global, now);
    const existingHook = this.#hookBuckets.get(hookKey);
    const hookBucket =
      existingHook === undefined
        ? { tokens: this.#perHook.maxRequests, lastRefillMs: now }
        : refillBucket(existingHook, this.#perHook, now);

    if (globalBucket.tokens < 1 || hookBucket.tokens < 1) {
      const globalRetry =
        globalBucket.tokens < 1 ? retryAfterSecondsFor(globalBucket, this.#global) : 0;
      const hookRetry = hookBucket.tokens < 1 ? retryAfterSecondsFor(hookBucket, this.#perHook) : 0;

      return { allowed: false, retryAfterSeconds: Math.max(globalRetry, hookRetry) };
    }

    return { allowed: true };
  }

  record(hookKey: string, now: number): void {
    const globalBucket = refillBucket(this.#globalBucket, this.#global, now);

    this.#globalBucket = {
      tokens: Math.max(0, globalBucket.tokens - 1),
      lastRefillMs: now,
    };

    const existingHook = this.#hookBuckets.get(hookKey);
    const hookBucket =
      existingHook === undefined
        ? { tokens: this.#perHook.maxRequests, lastRefillMs: now }
        : refillBucket(existingHook, this.#perHook, now);

    this.#hookBuckets.delete(hookKey);
    this.#pruneHookBuckets(now);

    this.#hookBuckets.set(hookKey, {
      tokens: Math.max(0, hookBucket.tokens - 1),
      lastRefillMs: now,
    });
  }

  #pruneHookBuckets(now: number): void {
    if (this.#hookBuckets.size < this.#maxTrackedHooks) {
      return;
    }

    for (const [key, bucket] of this.#hookBuckets) {
      if (now - bucket.lastRefillMs >= this.#perHook.windowMs) {
        this.#hookBuckets.delete(key);
      }
    }

    while (this.#hookBuckets.size >= this.#maxTrackedHooks) {
      const oldest = this.#hookBuckets.keys().next().value;

      if (oldest === undefined) {
        break;
      }

      this.#hookBuckets.delete(oldest);
    }
  }
}
