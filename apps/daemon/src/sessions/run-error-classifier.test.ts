import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatRunError, runIdSchema, type ModelSelection } from "@tetherbox/core";
import { AgentExitError, TurnTimeoutError } from "./agent-spawner.ts";
import { classifyRunFailure } from "./run-error-classifier.ts";

const runId = runIdSchema.parse("11111111-1111-4111-8111-111111111111");
const anthropicOAuth: ModelSelection = {
  provider: "anthropic",
  auth: "oauth",
  id: "claude-sonnet-4-5",
};
const openaiApiKey: ModelSelection = {
  provider: "openai",
  auth: "api-key",
  id: "gpt-4.1",
};

describe("classifyRunFailure", () => {
  it("classifies turn timeouts", () => {
    assert.deepEqual(
      classifyRunFailure({
        error: new TurnTimeoutError(runId),
        model: anthropicOAuth,
      }),
      { kind: "turn_timed_out" },
    );
  });

  it("classifies signal crashes even if an earlier proxy error occurred", () => {
    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, null, "SIGKILL"),
        model: anthropicOAuth,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "anthropic",
          authKind: "oauth",
          status: 429,
        },
      }),
      { kind: "agent_crashed", signal: "SIGKILL" },
    );
  });

  it("classifies proxy credential and auth failures", () => {
    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: openaiApiKey,
        proxyFailure: { kind: "missing_api_key", provider: "openai" },
      }),
      { kind: "provider_auth_missing", provider: "openai", auth: "api-key" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: anthropicOAuth,
        proxyFailure: { kind: "missing_oauth", provider: "anthropic" },
      }),
      { kind: "provider_auth_missing", provider: "anthropic", auth: "oauth" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: anthropicOAuth,
        proxyFailure: { kind: "oauth_refresh_failed", provider: "anthropic" },
      }),
      { kind: "provider_auth_expired", provider: "anthropic" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: anthropicOAuth,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "anthropic",
          authKind: "oauth",
          status: 401,
        },
      }),
      { kind: "provider_auth_expired", provider: "anthropic" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: openaiApiKey,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "openai",
          authKind: "api-key",
          status: 401,
        },
      }),
      { kind: "provider_auth_rejected", provider: "openai" },
    );
  });

  it("classifies rate limits, billing, context length, model, and upstream availability errors", () => {
    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: anthropicOAuth,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "anthropic",
          authKind: "oauth",
          status: 429,
        },
        turnErrorMessage: "Rate limit exceeded",
      }),
      { kind: "rate_limited", provider: "anthropic" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: openaiApiKey,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "openai",
          authKind: "api-key",
          status: 429,
        },
        turnErrorMessage: "You exceeded your current quota (insufficient_quota)",
      }),
      { kind: "provider_billing", provider: "openai" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: anthropicOAuth,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "anthropic",
          authKind: "oauth",
          status: 400,
        },
        turnErrorMessage: "prompt is too long: 210000 tokens > 200000 maximum",
      }),
      { kind: "context_length_exceeded", provider: "anthropic" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: openaiApiKey,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "openai",
          authKind: "api-key",
          status: 404,
        },
      }),
      { kind: "model_unavailable", provider: "openai", modelId: "gpt-4.1" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: anthropicOAuth,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "anthropic",
          authKind: "oauth",
          status: 529,
        },
      }),
      { kind: "provider_unavailable", provider: "anthropic", status: 529 },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: openaiApiKey,
        proxyFailure: { kind: "upstream_network_error", provider: "openai" },
      }),
      { kind: "provider_unreachable", provider: "openai" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: { provider: "google", auth: "api-key", id: "gemini-2.5-pro" },
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "google",
          authKind: "api-key",
          status: 400,
        },
        turnErrorMessage: "API key not valid. Please pass a valid API key. (API_KEY_INVALID)",
      }),
      { kind: "provider_auth_rejected", provider: "google" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: openaiApiKey,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "openai",
          authKind: "api-key",
          status: 408,
        },
        turnErrorMessage: "Request Timeout",
      }),
      { kind: "provider_unavailable", provider: "openai", status: 408 },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: openaiApiKey,
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "openai",
          authKind: "api-key",
          status: 403,
        },
        turnErrorMessage: "You do not have access to model gpt-4.1",
      }),
      { kind: "model_unavailable", provider: "openai", modelId: "gpt-4.1" },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: { provider: "google", auth: "api-key", id: "gemini-2.5-pro" },
        proxyFailure: {
          kind: "upstream_http_error",
          provider: "google",
          authKind: "api-key",
          status: 429,
        },
        turnErrorMessage: "RESOURCE_EXHAUSTED: Quota exceeded for project. Check your plan.",
      }),
      { kind: "provider_billing", provider: "google" },
    );
  });

  it("classifies errors from turnErrorMessage without proxy failure and never leaks secrets", () => {
    const secret = ["sk", "ant", "api03", "fake0000000000000000"].join("-");
    const classified = classifyRunFailure({
      error: new AgentExitError(runId, 1, null),
      model: openaiApiKey,
      turnErrorMessage: `401 Unauthorized: invalid_api_key Authorization: Bearer ${secret}`,
    });

    assert.deepEqual(classified, { kind: "provider_auth_rejected", provider: "openai" });
    assert.ok(!formatRunError(classified).includes(secret));
  });

  it("classifies unexpected exit without turnErrorMessage as agent_crashed and unknown errors as unknown", () => {
    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 2, null),
        model: anthropicOAuth,
      }),
      { kind: "agent_crashed", exitCode: 2 },
    );

    assert.deepEqual(
      classifyRunFailure({
        error: new AgentExitError(runId, 1, null),
        model: anthropicOAuth,
        turnErrorMessage: "Something completely unexpected happened",
      }),
      { kind: "unknown" },
    );
  });
});
