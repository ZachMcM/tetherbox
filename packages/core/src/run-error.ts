import { z } from "zod";
import { botIdSchema } from "./ids.ts";
import { llmAuthKindSchema, llmProviderSchema, type LlmProvider } from "./llm-auth.ts";

export const runErrorSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("model_not_configured"),
  }),
  z.object({
    kind: z.literal("bot_not_loaded"),
    botId: botIdSchema,
  }),
  z.object({
    kind: z.literal("provider_auth_missing"),
    provider: llmProviderSchema,
    auth: llmAuthKindSchema,
  }),
  z.object({
    kind: z.literal("provider_auth_expired"),
    provider: llmProviderSchema,
  }),
  z.object({
    kind: z.literal("provider_auth_rejected"),
    provider: llmProviderSchema,
  }),
  z.object({
    kind: z.literal("provider_billing"),
    provider: llmProviderSchema,
  }),
  z.object({
    kind: z.literal("rate_limited"),
    provider: llmProviderSchema,
  }),
  z.object({
    kind: z.literal("context_length_exceeded"),
    provider: llmProviderSchema.optional(),
  }),
  z.object({
    kind: z.literal("model_unavailable"),
    provider: llmProviderSchema,
    modelId: z.string().min(1),
  }),
  z.object({
    kind: z.literal("provider_unavailable"),
    provider: llmProviderSchema,
    status: z.number().int().optional(),
  }),
  z.object({
    kind: z.literal("provider_unreachable"),
    provider: llmProviderSchema,
  }),
  z.object({
    kind: z.literal("turn_timed_out"),
  }),
  z.object({
    kind: z.literal("agent_crashed"),
    signal: z.string().min(1).optional(),
    exitCode: z.number().int().optional(),
  }),
  z.object({
    kind: z.literal("daemon_restarted"),
  }),
  z.object({
    kind: z.literal("unknown"),
  }),
]);
export type RunError = z.infer<typeof runErrorSchema>;

export const GENERIC_RUN_ERROR_MESSAGE =
  "This run failed before it finished. Check the daemon logs.";

const PROVIDER_DISPLAY_NAMES: Readonly<Record<LlmProvider, string>> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  "openai-codex": "OpenAI Codex",
  google: "Google",
  openrouter: "OpenRouter",
  opencode: "OpenCode",
  xai: "xAI",
  "github-copilot": "GitHub Copilot",
};

export function providerDisplayName(provider: LlmProvider): string {
  return PROVIDER_DISPLAY_NAMES[provider];
}

export function formatRunError(error: RunError): string {
  switch (error.kind) {
    case "model_not_configured":
      return "No model is selected and no default model is configured. Choose one in Settings > Models & Providers.";
    case "bot_not_loaded":
      return `Bot "${error.botId}" is not loaded. Check its configuration in Settings > Bots.`;
    case "provider_auth_missing": {
      const name = providerDisplayName(error.provider);

      return error.auth === "oauth"
        ? `No ${name} login is connected. Sign in under Settings > Models & Providers.`
        : `No ${name} API key is configured. Add one in Settings > Models & Providers.`;
    }
    case "provider_auth_expired":
      return `Your ${providerDisplayName(error.provider)} login expired. Reconnect it in Settings > Models & Providers.`;
    case "provider_auth_rejected":
      return `Your ${providerDisplayName(error.provider)} API key was rejected. Check or replace it in Settings > Models & Providers.`;
    case "provider_billing": {
      const name = providerDisplayName(error.provider);

      return `${name} rejected the request because your account has no remaining credits or quota. Check your ${name} billing settings.`;
    }
    case "rate_limited":
      return `${providerDisplayName(error.provider)} rate-limited this request. Wait a moment and try again.`;
    case "context_length_exceeded":
      return "This conversation exceeded the model's context limit. Start a new session or rewind to an earlier message.";
    case "model_unavailable":
      return `The model "${error.modelId}" is not available from ${providerDisplayName(error.provider)}. Pick a different model in Settings > Models & Providers.`;
    case "provider_unavailable": {
      const name = providerDisplayName(error.provider);
      const status = error.status !== undefined ? ` (HTTP ${error.status})` : "";

      return `${name} is temporarily unavailable${status}. Try again in a moment.`;
    }
    case "provider_unreachable":
      return `Could not reach ${providerDisplayName(error.provider)}. Check the VM's network connection and try again.`;
    case "turn_timed_out":
      return "This turn timed out before finishing. Try breaking the task into smaller steps.";
    case "agent_crashed":
      if (error.signal === "SIGKILL") {
        return "The agent process was killed (possibly out of memory). Try again or simplify the task.";
      }

      if (error.signal !== undefined) {
        return `The agent process crashed (signal ${error.signal}). Check the daemon logs for details.`;
      }

      if (error.exitCode !== undefined) {
        return `The agent process exited unexpectedly (code ${error.exitCode}). Check the daemon logs for details.`;
      }

      return "The agent process exited unexpectedly. Check the daemon logs for details.";
    case "daemon_restarted":
      return "Daemon restarted before this run finished.";
    case "unknown":
      return GENERIC_RUN_ERROR_MESSAGE;
    default: {
      const exhaustive: never = error;

      return exhaustive;
    }
  }
}

const MAX_SANITIZED_ERROR_CHARS = 500;
const REDACTED = "[REDACTED]";

const SECRET_PATTERNS: readonly [RegExp, string][] = [
  // Authorization and API key headers (raw or JSON-formatted)
  [
    /((?:"|')?(?:authorization|proxy-authorization)(?:"|')?\s*[:=]\s*(?:"|')?)(?:(?:bearer|basic|token|apikey|api-key)\s+)?[^\s"',}\]]+/gi,
    `$1${REDACTED}`,
  ],
  [
    /((?:"|')?(?:x-api-key|x-goog-api-key|x-tetherbox-run-token|x-tetherbox-secret-key)(?:"|')?\s*[:=]\s*(?:"|')?)[^\s"',}\]]+/gi,
    `$1${REDACTED}`,
  ],
  [/(\b(?:bearer|basic)\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${REDACTED}`],
  // Common provider keys and tokens
  [/\bsk-(?:ant|proj|or|live|test|svcacct)-[A-Za-z0-9_-]{8,}\b/g, REDACTED],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, REDACTED],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/g, REDACTED],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, REDACTED],
  [/\bxai-[A-Za-z0-9_-]{16,}\b/g, REDACTED],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, REDACTED],
  [/\bya29\.[0-9A-Za-z._-]{20,}\b/g, REDACTED],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED],
  // Query param ?key=... (e.g. Google API keys)
  [/([?&]key=)[^&\s"']+/gi, `$1${REDACTED}`],
  // Key-value secret fields in JSON or query params
  [
    /((?:"|')?(?:access_token|refresh_token|id_token|client_secret|api_key|apikey|apiKey|secret|password|token)(?:"|')?\s*[:=]\s*(?:"|')?)[^\s"',&}\]]+/gi,
    `$1${REDACTED}`,
  ],
];

/**
 * Strips known secret values, credentials, tokens, and Authorization headers from error strings
 * without truncating structured payloads (such as upstream JSON error bodies).
 */
export function redactErrorSecrets(raw: string, extraSecrets: readonly string[] = []): string {
  let sanitized = raw;

  for (const secret of extraSecrets) {
    if (secret.length > 0) {
      sanitized = sanitized.replaceAll(secret, REDACTED);
    }
  }

  for (const [pattern, replacement] of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }

  return sanitized;
}

/**
 * Strips credentials, tokens, and Authorization headers from error strings and caps length before
 * they cross a process boundary or are surfaced to the agent or UI.
 */
export function sanitizeErrorText(raw: string, extraSecrets: readonly string[] = []): string {
  const sanitized = redactErrorSecrets(raw, extraSecrets).trim();

  if (sanitized.length <= MAX_SANITIZED_ERROR_CHARS) {
    return sanitized;
  }

  return `${sanitized.slice(0, MAX_SANITIZED_ERROR_CHARS - 1).trimEnd()}…`;
}
