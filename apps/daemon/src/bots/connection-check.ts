import {
  CONFIG_PLACEHOLDER_PATTERN,
  RpcError,
  integrationConfigFieldSchemas,
  type IntegrationConfigInput,
  type Integration,
  type IntegrationConnectionCheckResult,
} from "@tetherbox/core";
import type { AgentProcessRunner } from "../clis/agent-process.ts";
import { probeBinary } from "../clis/status.ts";
import { sendWithSecret, type SecretStores } from "../proxy/secret-proxy.ts";

const COMMAND_CHECK_TIMEOUT_MS = 8_000;
const HTTP_CHECK_TIMEOUT_MS = 5_000;

export async function checkConnection({
  integration,
  input,
  runner,
  stores,
}: {
  integration: Integration;
  input: IntegrationConfigInput;
  runner: AgentProcessRunner;
  stores: SecretStores;
}): Promise<IntegrationConnectionCheckResult> {
  const check = integration.connectionCheck;

  if (check === undefined) {
    throw new RpcError(400, `"${integration.id}" does not define a connection check`);
  }

  const validated: Record<string, string> = {};

  for (const field of integration.configFields) {
    const parsed = integrationConfigFieldSchemas[field.kind].safeParse(
      input.config[field.key] ?? "",
    );

    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? `Invalid value for ${field.key}`,
      };
    }

    validated[field.key] = parsed.data;
  }

  if (check.kind === "http") {
    const rawUrl = validated[check.urlField];

    if (rawUrl === undefined) {
      return { ok: false, error: `Missing ${check.urlField}` };
    }

    const baseUrl = URL.parse(rawUrl);

    if (baseUrl === null || (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:")) {
      return { ok: false, error: `Invalid URL for ${check.urlField}` };
    }

    if (check.path !== undefined && (baseUrl.search !== "" || baseUrl.hash !== "")) {
      return {
        ok: false,
        error: `Invalid URL for ${check.urlField}: omit query string and fragment`,
      };
    }

    const targetUrl =
      check.path !== undefined
        ? URL.parse(
            `${baseUrl.origin}${baseUrl.pathname.replace(/\/+$/, "")}/${check.path.replace(/^\/+/, "")}`,
          )
        : baseUrl;

    if (targetUrl === null) {
      return { ok: false, error: `Invalid URL for ${check.urlField}` };
    }

    try {
      const response = await fetch(targetUrl, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(HTTP_CHECK_TIMEOUT_MS),
      });

      if (response.status >= 500) {
        return { ok: false, error: `HTTP ${response.status} from ${targetUrl.host}` };
      }

      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      return { ok: false, error: `Could not reach ${targetUrl.host}: ${message}` };
    }
  }

  if (check.kind === "http-secret") {
    const target = new URL(check.url);

    try {
      const result = await sendWithSecret(stores, {
        key: check.secretKey,
        target,
        request: new Request(target),
        signal: AbortSignal.timeout(HTTP_CHECK_TIMEOUT_MS),
      });

      if (!result.ok) {
        return { ok: false, error: result.error };
      }

      const { status } = result.upstream;

      await result.upstream.body?.cancel();

      if (status === 401 || status === 403) {
        return { ok: false, error: `${target.host} rejected ${check.secretKey} (HTTP ${status})` };
      }

      if (!result.upstream.ok) {
        return { ok: false, error: `HTTP ${status} from ${target.host}` };
      }

      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      return { ok: false, error: `Could not reach ${target.host}: ${message}` };
    }
  }

  if (integration.cli !== undefined) {
    const probe = await probeBinary(runner, integration.cli.binary);

    if (probe.kind === "missing") {
      return {
        ok: false,
        error: `${integration.cli.binary} is not installed yet. Install it first.`,
      };
    }

    if (probe.kind === "error") {
      return { ok: false, error: probe.message };
    }
  }

  const resolvedCommand = check.command.map((arg) =>
    arg.replaceAll(CONFIG_PLACEHOLDER_PATTERN, (_match, key: string) => validated[key] ?? ""),
  );
  const result = await runner.capture(resolvedCommand, {
    timeoutMs: COMMAND_CHECK_TIMEOUT_MS,
  });

  if (result.code === 0) {
    return { ok: true };
  }

  const detail = (result.stderr || result.stdout).trim();

  return {
    ok: false,
    error: detail !== "" ? detail : `Check exited with code ${result.code}`,
  };
}
