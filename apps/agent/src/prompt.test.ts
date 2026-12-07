import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { botIdSchema, runIdSchema, sessionIdSchema } from "@tetherbox/core";
import { WEBHOOK_PAYLOAD_PROMPT_BYTES, formatTrigger } from "./prompt.ts";

describe("formatTrigger webhook payload capping", () => {
  it("includes small webhook payloads verbatim without a truncation marker", () => {
    const prompt = formatTrigger({
      trigger: {
        kind: "webhook",
        hook: "github",
        prompt: "Review PR",
        payload: { action: "opened", number: 42 },
      },
      timezone: "UTC",
      surface: { kind: "app" },
    });

    assert.ok(prompt.includes('Webhook "github" received a payload.'));
    assert.ok(prompt.includes('"number": 42'));
    assert.ok(!prompt.includes("was truncated at"));
  });

  it("truncates oversized webhook payloads with a clear marker and preserves UTF-8 boundaries", () => {
    // 4-byte emoji repeated so truncation falls cleanly on a multi-byte character boundary.
    const bigPayload = { data: "🚀".repeat(12_000) };
    const serializedBytes = Buffer.byteLength(JSON.stringify(bigPayload, null, 2), "utf8");

    assert.ok(serializedBytes > WEBHOOK_PAYLOAD_PROMPT_BYTES);

    const prompt = formatTrigger({
      trigger: {
        kind: "webhook",
        hook: "github",
        prompt: "Review PR",
        payload: bigPayload,
      },
      timezone: "UTC",
      surface: { kind: "app" },
    });

    assert.ok(
      prompt.includes(
        `[Webhook payload was ${serializedBytes} bytes and was truncated at ${WEBHOOK_PAYLOAD_PROMPT_BYTES} bytes.]`,
      ),
    );
    assert.ok(!prompt.includes("\uFFFD"), "should not split multi-byte UTF-8 characters");

    const fencedMatch = prompt.match(/```json\n([\s\S]*?)\n```/);

    assert.ok(fencedMatch !== null);
    assert.ok(Buffer.byteLength(fencedMatch[1] ?? "", "utf8") <= WEBHOOK_PAYLOAD_PROMPT_BYTES);
  });

  it("handles undefined webhook payloads cleanly", () => {
    const prompt = formatTrigger({
      trigger: {
        kind: "webhook",
        hook: "public",
        prompt: "Check event",
        payload: undefined,
      },
      timezone: "UTC",
      surface: { kind: "app" },
    });

    assert.ok(prompt.includes("```json\nnull\n```"));
  });
});

describe("formatTrigger channel surfaces", () => {
  const surface = { kind: "channel", provider: "telegram", peerName: "Sam" } as const;

  it("formats channel texts without the background rule", () => {
    const prompt = formatTrigger({
      trigger: {
        kind: "channel",
        provider: "telegram",
        peerName: "Sam",
        text: "hi",
        attachments: [],
      },
      timezone: "UTC",
      surface,
    });

    assert.ok(prompt.endsWith("\n\nhi"));
    assert.ok(!prompt.includes("background run"));
    assert.ok(!prompt.includes("NO_REPLY"));
  });

  it("lets background turns in a channel inbox stay silent", () => {
    const prompt = formatTrigger({
      trigger: { kind: "reminder", name: "standup", prompt: "Remind me about standup" },
      timezone: "UTC",
      surface,
    });

    assert.ok(prompt.includes("reply with exactly NO_REPLY"));
    assert.ok(!prompt.includes("nobody is watching"));
  });

  it("formats finished delegated runs", () => {
    const prompt = formatTrigger({
      trigger: {
        kind: "run_finished",
        botId: botIdSchema.parse("work"),
        sessionId: sessionIdSchema.parse("22222222-2222-4222-8222-222222222222"),
        sessionTitle: "Auth refactor",
        runId: runIdSchema.parse("33333333-3333-4333-8333-333333333333"),
        outcome: { status: "completed", finalText: "Tests pass." },
      },
      timezone: "UTC",
      surface: { kind: "app" },
    });

    assert.ok(
      prompt.includes('("Auth refactor", bot "work") completed. Its final reply:\n\nTests pass.'),
    );
  });
});
