import type { ModelSelection, RunError } from "@tetherbox/core";
import type { LlmProxyFailure } from "../proxy/llm-proxy.ts";
import { AgentExitError, TurnTimeoutError } from "./agent-spawner.ts";

const BILLING_PATTERN =
  /insufficient[_\s-]?quota|quota[_\s-]?exceeded|exceeded.*quota|credit balance|billing|out of credits|payment required|check your plan/i;
const RATE_LIMIT_PATTERN = /rate[_\s-]?limit|too many requests|\b429\b/i;
const CONTEXT_LENGTH_PATTERN =
  /context[_\s-]?length|prompt is too long|too many tokens|maximum context|token limit|input is too long|request too large|\b413\b/i;
const MODEL_UNAVAILABLE_PATTERN =
  /unknown model|model[_\s-]?not[_\s-]?found|does not exist|does not support built-in web search|invalid model|deprecated model|not have access to.*model|access.*model.*denied|permission denied.*model/i;
const AUTH_EXPIRED_PATTERN =
  /token.*expired|oauth.*expired|invalid_grant|refresh.*failed|re-?authenticate|session.*expired/i;
const AUTH_REJECTED_PATTERN =
  /invalid[_\s-]?api[_\s-]?key|api[_\s-]?key[_\s-]?(?:invalid|not valid)|authentication[_\s-]?error|unauthorized|invalid x-api-key|incorrect api key|\b401\b/i;
const OVERLOADED_PATTERN =
  /overloaded|service unavailable|bad gateway|gateway timeout|request timeout|temporarily unavailable|\b408\b|\b502\b|\b503\b|\b504\b|\b529\b/i;

function classifyProxyFailure(
  failure: LlmProxyFailure,
  model: ModelSelection,
  turnErrorMessage: string | undefined,
): RunError | undefined {
  switch (failure.kind) {
    case "missing_api_key":
      return { kind: "provider_auth_missing", provider: failure.provider, auth: "api-key" };
    case "missing_oauth":
      return { kind: "provider_auth_missing", provider: failure.provider, auth: "oauth" };
    case "oauth_refresh_failed":
      return { kind: "provider_auth_expired", provider: failure.provider };
    case "upstream_network_error":
      return { kind: "provider_unreachable", provider: failure.provider };
    case "upstream_http_error": {
      const { provider, authKind, status } = failure;

      if (status === 401 || status === 403) {
        if (
          status === 403 &&
          turnErrorMessage !== undefined &&
          MODEL_UNAVAILABLE_PATTERN.test(turnErrorMessage)
        ) {
          return { kind: "model_unavailable", provider, modelId: model.id };
        }

        return authKind === "oauth"
          ? { kind: "provider_auth_expired", provider }
          : { kind: "provider_auth_rejected", provider };
      }

      if (status === 402) {
        return { kind: "provider_billing", provider };
      }

      if (status === 429) {
        if (turnErrorMessage !== undefined && BILLING_PATTERN.test(turnErrorMessage)) {
          return { kind: "provider_billing", provider };
        }

        return { kind: "rate_limited", provider };
      }

      if (status === 404) {
        return { kind: "model_unavailable", provider, modelId: model.id };
      }

      if (status === 413) {
        return { kind: "context_length_exceeded", provider };
      }

      if (status === 400 && turnErrorMessage !== undefined) {
        if (AUTH_EXPIRED_PATTERN.test(turnErrorMessage)) {
          return { kind: "provider_auth_expired", provider };
        }

        if (AUTH_REJECTED_PATTERN.test(turnErrorMessage)) {
          return authKind === "oauth"
            ? { kind: "provider_auth_expired", provider }
            : { kind: "provider_auth_rejected", provider };
        }

        if (CONTEXT_LENGTH_PATTERN.test(turnErrorMessage)) {
          return { kind: "context_length_exceeded", provider };
        }

        if (BILLING_PATTERN.test(turnErrorMessage)) {
          return { kind: "provider_billing", provider };
        }

        if (MODEL_UNAVAILABLE_PATTERN.test(turnErrorMessage)) {
          return { kind: "model_unavailable", provider, modelId: model.id };
        }
      }

      if (status === 408 || status >= 500 || status === 529) {
        return { kind: "provider_unavailable", provider, status };
      }

      return undefined;
    }
    default: {
      const exhaustive: never = failure;

      return exhaustive;
    }
  }
}

function classifyErrorMessage(message: string, model: ModelSelection): RunError | undefined {
  if (MODEL_UNAVAILABLE_PATTERN.test(message)) {
    return { kind: "model_unavailable", provider: model.provider, modelId: model.id };
  }

  if (CONTEXT_LENGTH_PATTERN.test(message)) {
    return { kind: "context_length_exceeded", provider: model.provider };
  }

  if (BILLING_PATTERN.test(message)) {
    return { kind: "provider_billing", provider: model.provider };
  }

  if (RATE_LIMIT_PATTERN.test(message)) {
    return { kind: "rate_limited", provider: model.provider };
  }

  if (AUTH_EXPIRED_PATTERN.test(message)) {
    return { kind: "provider_auth_expired", provider: model.provider };
  }

  if (AUTH_REJECTED_PATTERN.test(message)) {
    return model.auth === "oauth"
      ? { kind: "provider_auth_expired", provider: model.provider }
      : { kind: "provider_auth_rejected", provider: model.provider };
  }

  if (OVERLOADED_PATTERN.test(message)) {
    return { kind: "provider_unavailable", provider: model.provider };
  }

  return undefined;
}

export interface ClassifyRunFailureInput {
  error: unknown;
  model: ModelSelection;
  proxyFailure?: LlmProxyFailure | undefined;
  turnErrorMessage?: string | undefined;
}

export function classifyRunFailure({
  error,
  model,
  proxyFailure,
  turnErrorMessage,
}: ClassifyRunFailureInput): RunError {
  if (error instanceof TurnTimeoutError) {
    return { kind: "turn_timed_out" };
  }

  if (error instanceof AgentExitError && error.signal !== null) {
    return { kind: "agent_crashed", signal: error.signal };
  }

  if (proxyFailure !== undefined) {
    const fromProxy = classifyProxyFailure(proxyFailure, model, turnErrorMessage);

    if (fromProxy !== undefined) {
      return fromProxy;
    }
  }

  if (turnErrorMessage !== undefined) {
    const fromTurnError = classifyErrorMessage(turnErrorMessage, model);

    if (fromTurnError !== undefined) {
      return fromTurnError;
    }
  }

  if (error instanceof AgentExitError && turnErrorMessage === undefined) {
    return {
      kind: "agent_crashed",
      ...(error.signal !== null ? { signal: error.signal } : {}),
      ...(error.exitCode !== null ? { exitCode: error.exitCode } : {}),
    };
  }

  return { kind: "unknown" };
}
