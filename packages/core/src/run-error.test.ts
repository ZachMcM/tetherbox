import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { botIdSchema } from "./ids.ts";
import {
  formatRunError,
  GENERIC_RUN_ERROR_MESSAGE,
  redactErrorSecrets,
  runErrorSchema,
  sanitizeErrorText,
  type RunError,
} from "./run-error.ts";

describe("formatRunError", () => {
  it("formats actionable messages for every RunError kind", () => {
    const cases: [RunError, RegExp][] = [
      [{ kind: "model_not_configured" }, /Settings > Models & Providers/],
      [{ kind: "bot_not_loaded", botId: botIdSchema.parse("work") }, /Bot "work" is not loaded/],
      [
        { kind: "provider_auth_missing", provider: "anthropic", auth: "oauth" },
        /No Anthropic login is connected.*Settings > Models & Providers/,
      ],
      [
        { kind: "provider_auth_missing", provider: "openai", auth: "api-key" },
        /No OpenAI API key is configured.*Settings > Models & Providers/,
      ],
      [
        { kind: "provider_auth_expired", provider: "anthropic" },
        /Your Anthropic login expired\. Reconnect it in Settings > Models & Providers\./,
      ],
      [
        { kind: "provider_auth_rejected", provider: "openai" },
        /Your OpenAI API key was rejected.*Settings > Models & Providers/,
      ],
      [{ kind: "provider_billing", provider: "openrouter" }, /OpenRouter.*billing/],
      [{ kind: "rate_limited", provider: "anthropic" }, /Anthropic rate-limited/],
      [{ kind: "context_length_exceeded", provider: "openai" }, /context limit/],
      [
        { kind: "model_unavailable", provider: "google", modelId: "gemini-missing" },
        /gemini-missing.*Google/,
      ],
      [
        { kind: "provider_unavailable", provider: "anthropic", status: 529 },
        /Anthropic is temporarily unavailable \(HTTP 529\)/,
      ],
      [{ kind: "provider_unreachable", provider: "xai" }, /Could not reach xAI/],
      [{ kind: "turn_timed_out" }, /timed out/],
      [{ kind: "agent_crashed", signal: "SIGKILL" }, /killed.*out of memory/],
      [{ kind: "agent_crashed", signal: "SIGSEGV" }, /signal SIGSEGV/],
      [{ kind: "agent_crashed", exitCode: 137 }, /code 137/],
      [{ kind: "daemon_restarted" }, /Daemon restarted/],
    ];

    for (const [error, pattern] of cases) {
      const parsed = runErrorSchema.parse(error);
      const formatted = formatRunError(parsed);

      assert.match(formatted, pattern);
      assert.notEqual(formatted, GENERIC_RUN_ERROR_MESSAGE);
    }

    assert.equal(formatRunError({ kind: "unknown" }), GENERIC_RUN_ERROR_MESSAGE);
  });
});

describe("sanitizeErrorText", () => {
  it("redacts Authorization headers, API keys, JWTs, and token fields", () => {
    const anthropicOAuth = ["sk", "ant", "oat01", "fake0000000000000000"].join("-");
    const basicCred = Buffer.from("user:pass").toString("base64");
    const openaiKey = ["sk", "proj", "fake0000000000000000"].join("-");
    const runToken = "0".repeat(32);
    const googleKey = ["AIza", "SyFakeKey00000000000000000"].join("");
    const googleOAuth = ["ya29", "a0FakeToken0000000000000000"].join(".");
    const refreshToken = ["rt", "fake", "value"].join("_");
    const jwt = [
      Buffer.from('{"alg":"HS256"}').toString("base64url"),
      Buffer.from('{"sub":"1234567890"}').toString("base64url"),
      "fakesignature123456",
    ].join(".");
    const githubPat = ["ghp", "0".repeat(36)].join("_");

    const raw = [
      `Authorization: Bearer ${anthropicOAuth}`,
      `{"authorization": "Basic ${basicCred}", "x-api-key": "${openaiKey}"}`,
      `x-tetherbox-run-token: ${runToken}`,
      `https://generativelanguage.googleapis.com/v1/models?key=${googleKey}`,
      `{"access_token":"${googleOAuth}","refresh_token":"${refreshToken}"}`,
      `jwt=${jwt}`,
      githubPat,
    ].join("\n");

    const sanitized = sanitizeErrorText(raw);

    for (const leaked of [
      anthropicOAuth,
      basicCred,
      openaiKey,
      runToken,
      googleKey,
      googleOAuth,
      refreshToken,
      jwt,
      githubPat,
    ]) {
      assert.ok(!sanitized.includes(leaked), `expected ${leaked} to be redacted`);
    }

    assert.match(sanitized, /\[REDACTED\]/);
  });

  it("truncates overly long messages", () => {
    const long = "a".repeat(800);
    const sanitized = sanitizeErrorText(long);

    assert.equal(sanitized.length, 500);
    assert.ok(sanitized.endsWith("…"));
  });

  it("redacts explicit secret values without truncating structured error bodies", () => {
    const rawSecret = "opaque-custom-provider-credential-without-prefix";
    const body = JSON.stringify({
      error: { message: `Invalid key ${rawSecret}`, padding: "x".repeat(600) },
    });
    const redacted = redactErrorSecrets(body, [rawSecret]);

    assert.ok(!redacted.includes(rawSecret));
    assert.ok(redacted.includes("[REDACTED]"));
    assert.ok(redacted.length > 500);
    assert.doesNotThrow(() => JSON.parse(redacted));
  });
});
