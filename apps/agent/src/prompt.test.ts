import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WEBHOOK_PAYLOAD_PROMPT_BYTES, formatTrigger } from "./prompt.ts";

describe("formatTrigger webhook payload capping", () => {
  it("includes small webhook payloads verbatim without a truncation marker", () => {
    const prompt = formatTrigger(
      {
        kind: "webhook",
        hook: "github",
        prompt: "Review PR",
        payload: { action: "opened", number: 42 },
      },
      "UTC",
    );

    assert.ok(prompt.includes('Webhook "github" received a payload.'));
    assert.ok(prompt.includes('"number": 42'));
    assert.ok(!prompt.includes("was truncated at"));
  });

  it("truncates oversized webhook payloads with a clear marker and preserves UTF-8 boundaries", () => {
    // 4-byte emoji repeated so truncation falls cleanly on a multi-byte character boundary.
    const bigPayload = { data: "🚀".repeat(12_000) };
    const serializedBytes = Buffer.byteLength(JSON.stringify(bigPayload, null, 2), "utf8");

    assert.ok(serializedBytes > WEBHOOK_PAYLOAD_PROMPT_BYTES);

    const prompt = formatTrigger(
      {
        kind: "webhook",
        hook: "github",
        prompt: "Review PR",
        payload: bigPayload,
      },
      "UTC",
    );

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
    const prompt = formatTrigger(
      {
        kind: "webhook",
        hook: "public",
        prompt: "Check event",
        payload: undefined,
      },
      "UTC",
    );

    assert.ok(prompt.includes("```json\nnull\n```"));
  });
});
