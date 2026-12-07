import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import {
  RpcError,
  botIdSchema,
  entryNameSchema,
  runIdSchema,
  secretKeySchema,
  sessionIdSchema,
  type BotId,
  type EntryName,
  type RunRecord,
  type SecretKey,
  type TurnTrigger,
  type Webhook,
} from "@tetherbox/core";
import type { LoadedBot } from "../../bots/registry.ts";
import type { StoredSecret } from "../../credentials/secret-store.ts";
import { createPublicServer, type PublicServerOptions } from "./server.ts";

const BOT_ID = botIdSchema.parse("assistant");
const GITHUB_HOOK = entryNameSchema.parse("github");
const LINEAR_HOOK = entryNameSchema.parse("linear");
const SENTRY_HOOK = entryNameSchema.parse("sentry");
const PUBLIC_HOOK = entryNameSchema.parse("public");
const GITHUB_SECRET_KEY = secretKeySchema.parse("GITHUB_WEBHOOK");
const LINEAR_SECRET_KEY = secretKeySchema.parse("LINEAR_WEBHOOK");
const SENTRY_SECRET_KEY = secretKeySchema.parse("SENTRY_WEBHOOK");
const PROXY_SECRET_KEY = secretKeySchema.parse("PROXY_ONLY");

function sign(secret: string, body: Uint8Array | string, prefix = ""): string {
  return `${prefix}${createHmac("sha256", secret).update(body).digest("hex")}`;
}

function testUuid(counter: number): string {
  return `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
}

interface EnqueuedCall {
  botId: BotId;
  trigger: TurnTrigger;
}

function createHarness(
  options: PublicServerOptions & {
    extraHooks?: Record<string, Webhook>;
    enqueueError?: () => Error | undefined;
  } = {},
) {
  const webhooks = new Map<EntryName, Webhook>([
    [
      GITHUB_HOOK,
      {
        prompt: "Handle GitHub event",
        verify: {
          kind: "hmac-sha256",
          secretKey: GITHUB_SECRET_KEY,
          header: "X-Hub-Signature-256",
        },
      },
    ],
    [
      LINEAR_HOOK,
      {
        prompt: "Handle Linear event",
        verify: {
          kind: "hmac-sha256",
          secretKey: LINEAR_SECRET_KEY,
          header: "Linear-Signature",
        },
      },
    ],
    [
      SENTRY_HOOK,
      {
        prompt: "Handle Sentry event",
        verify: {
          kind: "hmac-sha256",
          secretKey: SENTRY_SECRET_KEY,
          header: "Sentry-Hook-Signature",
        },
      },
    ],
    [
      PUBLIC_HOOK,
      {
        prompt: "Handle public event",
        verify: { kind: "public" },
      },
    ],
  ]);

  if (options.extraHooks !== undefined) {
    for (const [name, hook] of Object.entries(options.extraHooks)) {
      webhooks.set(entryNameSchema.parse(name), hook);
    }
  }

  const bot: LoadedBot = {
    id: BOT_ID,
    dir: "/tmp/bot",
    cron: new Map(),
    webhooks,
  };

  const secretValues = new Map<SecretKey, StoredSecret>([
    [GITHUB_SECRET_KEY, { value: "gh-secret", binding: { kind: "daemon" } }],
    [LINEAR_SECRET_KEY, { value: "linear-secret", binding: { kind: "daemon" } }],
    [SENTRY_SECRET_KEY, { value: "sentry-secret", binding: { kind: "daemon" } }],
    [
      PROXY_SECRET_KEY,
      {
        value: "proxy-secret",
        binding: {
          kind: "proxy",
          domains: ["api.example.com"],
          inject: { kind: "bearer" },
        },
      },
    ],
  ]);

  const enqueued: EnqueuedCall[] = [];
  let sessionCounter = 0;

  const app = createPublicServer({
    registry: {
      get: (id) => (id === BOT_ID ? bot : undefined),
    },
    secrets: {
      get: async (key) => secretValues.get(key),
    },
    turns: {
      enqueue: (botId, trigger) => {
        const err = options.enqueueError?.();

        if (err !== undefined) {
          throw err;
        }

        enqueued.push({ botId, trigger });
        sessionCounter += 1;

        const sessionId = sessionIdSchema.parse(testUuid(sessionCounter));
        const run: RunRecord = {
          id: runIdSchema.parse(testUuid(sessionCounter + 1000)),
          sessionId,
          requestedAt: new Date(0).toISOString(),
          status: "queued",
        };

        return { sessionId, run, done: Promise.resolve() };
      },
    },
    options,
  });

  return { app, enqueued };
}

describe("public webhook server", () => {
  it("accepts GitHub, Linear, Sentry, and public webhooks", async () => {
    const { app, enqueued } = createHarness();
    const body = JSON.stringify({ event: "ping" });

    const gh = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": sign("gh-secret", body, "sha256="),
        "X-GitHub-Delivery": "gh-1",
      },
      body,
    });

    assert.equal(gh.status, 202);
    assert.deepEqual(await gh.json(), { accepted: true, sessionId: testUuid(1) });

    const linear = await app.request(`/hooks/${BOT_ID}/${LINEAR_HOOK}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Linear-Signature": sign("linear-secret", body),
        "Linear-Delivery": "lin-1",
      },
      body,
    });

    assert.equal(linear.status, 202);
    assert.deepEqual(await linear.json(), { accepted: true, sessionId: testUuid(2) });

    const sentry = await app.request(`/hooks/${BOT_ID}/${SENTRY_HOOK}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sentry-Hook-Signature": sign("sentry-secret", body),
      },
      body,
    });

    assert.equal(sentry.status, 202);
    assert.deepEqual(await sentry.json(), { accepted: true, sessionId: testUuid(3) });

    const pub = await app.request(`/hooks/${BOT_ID}/${PUBLIC_HOOK}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

    assert.equal(pub.status, 202);
    assert.deepEqual(await pub.json(), { accepted: true, sessionId: testUuid(4) });

    assert.equal(enqueued.length, 4);
  });

  describe("body size limit", () => {
    it("rejects requests whose Content-Length exceeds maxBodyBytes with 413 without reading", async () => {
      const { app, enqueued } = createHarness({ maxBodyBytes: 64 });
      let pulled = false;

      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled = true;
          controller.enqueue(new Uint8Array(128));
          controller.close();
        },
      });

      const request = new Request(`http://localhost/hooks/${BOT_ID}/${PUBLIC_HOOK}`, {
        method: "POST",
        headers: { "Content-Length": "128" },
        body: stream,
        duplex: "half",
      } as RequestInit);

      const res = await app.request(request);

      assert.equal(res.status, 413);
      assert.equal(pulled, false);
      assert.equal(enqueued.length, 0);
    });

    it("enforces maxBodyBytes while streaming and cancels before reading the rest", async () => {
      const { app, enqueued } = createHarness({ maxBodyBytes: 64 });
      let chunksSent = 0;
      let cancelled = false;

      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksSent += 1;
          controller.enqueue(new Uint8Array(40));
          if (chunksSent >= 10) {
            controller.close();
          }
        },
        cancel() {
          cancelled = true;
        },
      });

      const request = new Request(`http://localhost/hooks/${BOT_ID}/${PUBLIC_HOOK}`, {
        method: "POST",
        body: stream,
        duplex: "half",
      } as RequestInit);

      const res = await app.request(request);

      assert.equal(res.status, 413);
      assert.equal(cancelled, true);
      assert.ok(chunksSent <= 3, `expected early abort, sent ${chunksSent} chunks`);
      assert.equal(enqueued.length, 0);
    });

    it("accepts a body at exact maxBodyBytes and rejects maxBodyBytes + 1 uniformly on known and unknown hooks", async () => {
      const { app } = createHarness({ maxBodyBytes: 32 });
      const exactBody = "a".repeat(32);

      const okRes = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign("gh-secret", exactBody, "sha256=") },
        body: exactBody,
      });

      assert.equal(okRes.status, 202);

      // Oversized chunked/no-Content-Length body returns 413 identically on known and unknown hooks.
      const tooBigKnown = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        body: "a".repeat(33),
      });

      assert.equal(tooBigKnown.status, 413);

      const tooBigUnknown = await app.request("/hooks/no-such-bot/no-such-hook", {
        method: "POST",
        body: "a".repeat(33),
      });

      assert.equal(tooBigUnknown.status, 413);

      // Oversized streamed body on an unknown hook aborts early while counting in O(1) memory.
      let chunksSent = 0;
      let cancelled = false;
      const oversizedStream = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            chunksSent += 1;
            controller.enqueue(new Uint8Array(20));

            if (chunksSent >= 10) {
              controller.close();
            }
          },
          cancel() {
            cancelled = true;
          },
        },
        { highWaterMark: 0 },
      );

      const oversizedStreamRes = await app.request(
        new Request("http://localhost/hooks/no-such-bot/no-such-hook", {
          method: "POST",
          body: oversizedStream,
          duplex: "half",
        } as RequestInit),
      );

      assert.equal(oversizedStreamRes.status, 413);
      assert.equal(cancelled, true);
      assert.ok(chunksSent <= 3, `expected early abort, sent ${chunksSent} chunks`);

      const smallUnknown = await app.request("/hooks/no-such-bot/no-such-hook", {
        method: "POST",
        body: "a".repeat(16),
      });

      assert.equal(smallUnknown.status, 404);
    });
  });

  describe("uniform 404 responses", () => {
    it("returns identical 404 for unknown bot, unknown hook, missing signature, and bad signature", async () => {
      const { app, enqueued } = createHarness();
      const body = JSON.stringify({ hello: "world" });

      const responses = await Promise.all([
        app.request("/hooks/unknown-bot/github", { method: "POST", body }),
        app.request(`/hooks/${BOT_ID}/unknown-hook`, { method: "POST", body }),
        app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, { method: "POST", body }),
        app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
          method: "POST",
          headers: { "X-Hub-Signature-256": sign("wrong-secret", body, "sha256=") },
          body,
        }),
      ]);

      const bodies = await Promise.all(responses.map((r) => r.json()));

      for (const res of responses) {
        assert.equal(res.status, 404);
      }

      for (const parsed of bodies) {
        assert.deepEqual(parsed, { error: "not found" });
      }

      assert.equal(enqueued.length, 0);
    });
  });

  describe("raw byte verification and strict signature parsing", () => {
    it("computes HMAC over raw bytes including invalid UTF-8 sequences", async () => {
      const { app, enqueued } = createHarness();
      const rawBytes = new Uint8Array([0xff, 0xfe, 0x80, 0x7b, 0x7d]);

      const utf8DecodedSig = sign("gh-secret", Buffer.from(rawBytes).toString("utf8"), "sha256=");
      const badRes = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: { "X-Hub-Signature-256": utf8DecodedSig },
        body: rawBytes,
      });

      assert.equal(badRes.status, 404);

      const rawSig = sign("gh-secret", rawBytes, "sha256=");
      const goodRes = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: { "X-Hub-Signature-256": rawSig },
        body: rawBytes,
      });

      assert.equal(goodRes.status, 202);
      assert.equal(enqueued.length, 1);
    });

    it("rejects malformed signature headers strictly and accepts uppercase hex", async () => {
      const { app, enqueued } = createHarness();
      const body = JSON.stringify({ ok: true });
      const validHex = createHmac("sha256", "gh-secret").update(body).digest("hex");

      const invalidHeaders = [
        `sha256=${validHex}zzzz`,
        `sha256=${validHex}00`,
        `sha256=${validHex.slice(0, 62)}`,
        `sha256=sha256=${validHex}`,
        `sha256=${validHex.slice(0, 62)}gg`,
        "",
        "sha256=",
      ];

      for (const header of invalidHeaders) {
        const res = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
          method: "POST",
          headers: { "X-Hub-Signature-256": header },
          body,
        });

        assert.equal(res.status, 404, `expected 404 for signature "${header}"`);
      }

      assert.equal(enqueued.length, 0);

      const uppercaseRes = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: { "X-Hub-Signature-256": `sha256=${validHex.toUpperCase()}` },
        body,
      });

      assert.equal(uppercaseRes.status, 202);
      assert.equal(enqueued.length, 1);
    });

    it("rejects hooks referencing a non-daemon secret", async () => {
      const { app, enqueued } = createHarness({
        extraHooks: {
          "bad-binding": {
            prompt: "Should not run",
            verify: {
              kind: "hmac-sha256",
              secretKey: PROXY_SECRET_KEY,
              header: "X-Signature",
            },
          },
        },
      });
      const body = "{}";

      const res = await app.request(`/hooks/${BOT_ID}/bad-binding`, {
        method: "POST",
        headers: { "X-Signature": sign("proxy-secret", body) },
        body,
      });

      assert.equal(res.status, 404);
      assert.equal(enqueued.length, 0);
    });
  });

  describe("replay and duplicate protection", () => {
    it("deduplicates on provider delivery ID header and does not allow unauthenticated cache poisoning", async () => {
      const { app, enqueued } = createHarness();
      const body = JSON.stringify({ action: "opened" });
      const validSig = sign("gh-secret", body, "sha256=");

      // Unauthenticated probe with the same delivery ID must NOT poison the cache.
      const spoofed = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: {
          "X-Hub-Signature-256": sign("wrong-secret", body, "sha256="),
          "X-GitHub-Delivery": "delivery-123",
        },
        body,
      });

      assert.equal(spoofed.status, 404);

      const first = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: {
          "X-Hub-Signature-256": validSig,
          "X-GitHub-Delivery": "delivery-123",
        },
        body,
      });

      assert.equal(first.status, 202);
      assert.deepEqual(await first.json(), { accepted: true, sessionId: testUuid(1) });

      const duplicate = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: {
          "X-Hub-Signature-256": validSig,
          "X-GitHub-Delivery": "delivery-123",
        },
        body,
      });

      assert.equal(duplicate.status, 202);
      assert.deepEqual(await duplicate.json(), { accepted: true, duplicate: true });
      assert.equal(enqueued.length, 1);
    });

    it("strips a leading UTF-8 BOM when parsing JSON after verifying raw bytes", async () => {
      const { app, enqueued } = createHarness();
      const rawBytes = Buffer.concat([
        Buffer.from([0xef, 0xbb, 0xbf]),
        Buffer.from(JSON.stringify({ ok: true }), "utf8"),
      ]);

      const res = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: { "X-Hub-Signature-256": sign("gh-secret", rawBytes, "sha256=") },
        body: rawBytes,
      });

      assert.equal(res.status, 202);
      assert.equal(enqueued.length, 1);
      assert.equal(enqueued[0]?.trigger.kind, "webhook");

      if (enqueued[0]?.trigger.kind === "webhook") {
        assert.deepEqual(enqueued[0].trigger.payload, { ok: true });
      }
    });

    it("falls back to signature plus body hash when no delivery ID header is present", async () => {
      const { app, enqueued } = createHarness();
      const body = JSON.stringify({ issue: 42 });
      const sig = sign("sentry-secret", body);

      const first = await app.request(`/hooks/${BOT_ID}/${SENTRY_HOOK}`, {
        method: "POST",
        headers: { "Sentry-Hook-Signature": sig },
        body,
      });

      assert.equal(first.status, 202);

      const replay = await app.request(`/hooks/${BOT_ID}/${SENTRY_HOOK}`, {
        method: "POST",
        headers: { "Sentry-Hook-Signature": sig },
        body,
      });

      assert.equal(replay.status, 202);
      assert.deepEqual(await replay.json(), { accepted: true, duplicate: true });
      assert.equal(enqueued.length, 1);
    });

    it("blocks replays even when unsigned delivery ID headers or signature spelling are mutated", async () => {
      const { app, enqueued } = createHarness();
      const body = JSON.stringify({ action: "synchronize" });
      const rawHex = createHmac("sha256", "gh-secret").update(body).digest("hex");

      const first = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: {
          "X-Hub-Signature-256": `sha256=${rawHex}`,
          "X-GitHub-Delivery": "orig-id",
        },
        body,
      });

      assert.equal(first.status, 202);

      // Mutated unsigned delivery ID must still be caught by canonical signature + body key.
      const mutatedDeliveryId = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: {
          "X-Hub-Signature-256": `sha256=${rawHex}`,
          "X-GitHub-Delivery": "attacker-forged-id",
        },
        body,
      });

      assert.equal(mutatedDeliveryId.status, 202);
      assert.deepEqual(await mutatedDeliveryId.json(), { accepted: true, duplicate: true });

      // Uppercase hex without sha256= prefix and no delivery ID must also be caught.
      const mutatedSigSpelling = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers: { "X-Hub-Signature-256": rawHex.toUpperCase() },
        body,
      });

      assert.equal(mutatedSigSpelling.status, 202);
      assert.deepEqual(await mutatedSigSpelling.json(), { accepted: true, duplicate: true });
      assert.equal(enqueued.length, 1);
    });

    it("deduplicates Sentry deliveries using Request-ID", async () => {
      const { app, enqueued } = createHarness();
      const body1 = JSON.stringify({ event: "a" });
      const body2 = JSON.stringify({ event: "b" });

      const first = await app.request(`/hooks/${BOT_ID}/${SENTRY_HOOK}`, {
        method: "POST",
        headers: {
          "Sentry-Hook-Signature": sign("sentry-secret", body1),
          "Request-ID": "sentry-req-1",
        },
        body: body1,
      });

      assert.equal(first.status, 202);

      const retry = await app.request(`/hooks/${BOT_ID}/${SENTRY_HOOK}`, {
        method: "POST",
        headers: {
          "Sentry-Hook-Signature": sign("sentry-secret", body2),
          "Request-ID": "sentry-req-1",
        },
        body: body2,
      });

      assert.equal(retry.status, 202);
      assert.deepEqual(await retry.json(), { accepted: true, duplicate: true });
      assert.equal(enqueued.length, 1);
    });

    it("expires dedupe entries after TTL and enforces maxEntries bound", async () => {
      let currentTime = 1_000;
      // Each delivery with a delivery ID stores two keys (id + body).
      const { app, enqueued } = createHarness({
        dedupeTtlMs: 5_000,
        dedupeMaxEntries: 4,
        now: () => currentTime,
      });

      const send = (id: string) =>
        app.request(`/hooks/${BOT_ID}/${PUBLIC_HOOK}`, {
          method: "POST",
          headers: { "X-GitHub-Delivery": id },
          body: JSON.stringify({ id }),
        });

      assert.equal((await send("a")).status, 202);
      assert.equal((await send("b")).status, 202);
      assert.equal((await send("c")).status, 202); // evicts "a"
      assert.equal(enqueued.length, 3);

      // "a" was evicted due to maxEntries=2, so it is accepted again.
      assert.equal((await send("a")).status, 202);
      assert.equal(enqueued.length, 4);

      // "c" is still cached within TTL.
      const dupC = await send("c");

      assert.equal(dupC.status, 202);
      assert.deepEqual(await dupC.json(), { accepted: true, duplicate: true });
      assert.equal(enqueued.length, 4);

      // Advance past TTL: "c" is accepted again.
      currentTime += 5_001;
      assert.equal((await send("c")).status, 202);
      assert.equal(enqueued.length, 5);
    });
  });

  describe("rate limiting", () => {
    it("enforces per-hook and global rate limits without charging duplicates", async () => {
      let currentTime = 10_000;
      const { app, enqueued } = createHarness({
        perHookRateLimit: { maxRequests: 2, windowMs: 60_000 },
        globalRateLimit: { maxRequests: 3, windowMs: 60_000 },
        now: () => currentTime,
      });

      const sendPublic = (id: string) =>
        app.request(`/hooks/${BOT_ID}/${PUBLIC_HOOK}`, {
          method: "POST",
          headers: { "X-GitHub-Delivery": id },
          body: JSON.stringify({ id }),
        });

      const sendGithub = (id: string) => {
        const body = JSON.stringify({ id });

        return app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
          method: "POST",
          headers: {
            "X-Hub-Signature-256": sign("gh-secret", body, "sha256="),
            "X-GitHub-Delivery": id,
          },
          body,
        });
      };

      assert.equal((await sendPublic("p-1")).status, 202);
      assert.equal((await sendPublic("p-2")).status, 202);

      // Duplicate of p-1 returns 202 even when per-hook limit is exhausted.
      const dup = await sendPublic("p-1");

      assert.equal(dup.status, 202);
      assert.deepEqual(await dup.json(), { accepted: true, duplicate: true });

      // Third distinct delivery on public hook hits per-hook limit (2).
      const perHookLimited = await sendPublic("p-3");

      assert.equal(perHookLimited.status, 429);
      assert.ok(Number(perHookLimited.headers.get("retry-after")) >= 1);

      // Different hook still has 1 global token left.
      assert.equal((await sendGithub("g-1")).status, 202);

      // Next delivery on github hook hits global limit (3).
      const globalLimited = await sendGithub("g-2");

      assert.equal(globalLimited.status, 429);
      assert.ok(Number(globalLimited.headers.get("retry-after")) >= 1);
      assert.equal(enqueued.length, 3);

      // Advance clock so tokens refill; previously rate-limited delivery is accepted on retry.
      currentTime += 60_000;
      assert.equal((await sendPublic("p-3")).status, 202);
      assert.equal(enqueued.length, 4);
    });
  });

  describe("error handling", () => {
    it("returns 503 when turns.enqueue throws RpcError(409) and allows retry", async () => {
      let shuttingDown = true;
      const { app, enqueued } = createHarness({
        enqueueError: () =>
          shuttingDown ? new RpcError(409, 'bot "assistant" is not accepting turns') : undefined,
      });

      const body = JSON.stringify({ event: "deploy" });
      const headers = {
        "X-Hub-Signature-256": sign("gh-secret", body, "sha256="),
        "X-GitHub-Delivery": "deploy-1",
      };

      const unavailable = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers,
        body,
      });

      assert.equal(unavailable.status, 503);
      assert.deepEqual(await unavailable.json(), { error: "service unavailable" });
      assert.equal(enqueued.length, 0);

      // Retry after recovery succeeds because 503 was not recorded in dedupe cache.
      shuttingDown = false;
      const recovered = await app.request(`/hooks/${BOT_ID}/${GITHUB_HOOK}`, {
        method: "POST",
        headers,
        body,
      });

      assert.equal(recovered.status, 202);
      assert.deepEqual(await recovered.json(), { accepted: true, sessionId: testUuid(1) });
      assert.equal(enqueued.length, 1);
    });
  });
});

describe("channel webhooks", () => {
  const channelId = "44444444-4444-4444-8444-444444444444";
  const server = createPublicServer({
    registry: { get: () => undefined },
    secrets: { get: async () => undefined },
    turns: {
      enqueue: () => {
        throw new Error("channel webhooks never enqueue directly");
      },
    },
    channels: {
      handleWebhook: (id, headers) =>
        id === channelId && headers.get("x-secret") === "ok" ? "accepted" : "not_found",
    },
  });
  const post = (path: string, headers: Record<string, string> = {}) =>
    server.request(path, { method: "POST", headers, body: "{}" });

  it("acknowledges verified deliveries", async () => {
    const response = await post(`/channels/${channelId}/webhook`, { "x-secret": "ok" });

    assert.equal(response.status, 200);
  });

  it("returns 404 for unverified deliveries and unknown channels", async () => {
    assert.equal((await post(`/channels/${channelId}/webhook`)).status, 404);
    assert.equal((await post("/channels/not-a-uuid/webhook", { "x-secret": "ok" })).status, 404);
  });
});
