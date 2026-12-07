import {
  redactErrorSecrets,
  RUN_TOKEN_HEADER,
  sanitizeErrorText,
  SECRET_KEY_HEADER,
  type LlmAuthKind,
  type LlmProvider,
} from "@tetherbox/core";
import type { LlmAccess, LlmOAuth } from "../credentials/llm-oauth.ts";
import type { SecretStore } from "../credentials/secret-store.ts";

type AuthScheme = "bearer" | "x-api-key" | "x-goog-api-key";
type LlmAuth = AuthScheme | "match-request";

interface LlmUpstream {
  readonly origin: `https://${string}`;
  readonly pathPrefix?: `/${string}`;
  readonly auth: LlmAuth;
}

const HOP_BY_HOP_HEADERS = [
  "connection",
  "host",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
] as const;

const STRIPPED_REQUEST_HEADERS = [
  ...HOP_BY_HOP_HEADERS,
  RUN_TOKEN_HEADER,
  SECRET_KEY_HEADER,
  "authorization",
  "x-api-key",
  "x-goog-api-key",
] as const;

const STRIPPED_RESPONSE_HEADERS = [
  ...HOP_BY_HOP_HEADERS,
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-goog-api-key",
  "set-cookie",
  "www-authenticate",
  "content-encoding",
  "content-length",
] as const;

const LLM_UPSTREAMS: Readonly<Record<LlmProvider, LlmUpstream>> = {
  anthropic: { origin: "https://api.anthropic.com", auth: "x-api-key" },
  openai: { origin: "https://api.openai.com", auth: "bearer" },
  "openai-codex": { origin: "https://chatgpt.com", pathPrefix: "/backend-api", auth: "bearer" },
  google: { origin: "https://generativelanguage.googleapis.com", auth: "x-goog-api-key" },
  openrouter: { origin: "https://openrouter.ai", pathPrefix: "/api", auth: "match-request" },
  opencode: { origin: "https://opencode.ai", pathPrefix: "/inference", auth: "match-request" },
  xai: { origin: "https://api.x.ai", auth: "bearer" },
  "github-copilot": {
    origin: "https://api.individual.githubcopilot.com",
    auth: "match-request",
  },
};

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

function detectRequestAuth(headers: Headers): AuthScheme {
  if (headers.has("x-api-key")) {
    return "x-api-key";
  }

  if (headers.has("x-goog-api-key")) {
    return "x-goog-api-key";
  }

  return "bearer";
}

function applyAuth(
  headers: Headers,
  auth: LlmAuth,
  originalHeaders: Headers,
  secretValue: string,
): void {
  const scheme = auth === "match-request" ? detectRequestAuth(originalHeaders) : auth;

  switch (scheme) {
    case "bearer":
      headers.set("authorization", `Bearer ${secretValue}`);
      break;
    case "x-api-key":
    case "x-goog-api-key":
      headers.set(scheme, secretValue);
      break;
    default: {
      const exhaustive: never = scheme;

      return exhaustive;
    }
  }
}

function matchesPathPrefix(pathname: string, prefix: `/${string}`): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function buildTargetUrl(
  requestUrl: string,
  provider: LlmProvider,
  upstream: LlmUpstream,
): URL | Response {
  const url = new URL(requestUrl);
  const routePrefix: `/${string}` = `/llm/${provider}`;

  if (!matchesPathPrefix(url.pathname, routePrefix)) {
    return fail(400, `expected ${routePrefix}/<path>`);
  }

  const restPath = url.pathname.slice(routePrefix.length) || "/";

  if (/%2e/i.test(restPath) || /%5c/i.test(restPath)) {
    return fail(400, "encoded path traversal is not allowed");
  }

  const target = URL.parse(`${upstream.origin}${restPath}${url.search}`);

  if (
    target === null ||
    target.origin !== upstream.origin ||
    target.username !== "" ||
    target.password !== ""
  ) {
    return fail(400, "invalid upstream path");
  }

  if (
    upstream.pathPrefix !== undefined &&
    !matchesPathPrefix(target.pathname, upstream.pathPrefix)
  ) {
    return fail(403, `provider ${provider} only allows paths under ${upstream.pathPrefix}`);
  }

  return target;
}

export interface LlmCredentialSources {
  secrets: Pick<SecretStore, "getLlm">;
  oauth: Pick<LlmOAuth, "access">;
}

export type LlmProxyFailure =
  | { kind: "missing_api_key"; provider: LlmProvider }
  | { kind: "missing_oauth"; provider: LlmProvider }
  | { kind: "oauth_refresh_failed"; provider: LlmProvider }
  | { kind: "upstream_network_error"; provider: LlmProvider }
  | { kind: "upstream_http_error"; provider: LlmProvider; authKind: LlmAuthKind; status: number };

export interface ProxyLlmInput {
  provider: LlmProvider;
  authKind: LlmAuthKind;
  request: Request;
  onFailure?: (failure: LlmProxyFailure) => void;
  onSuccess?: () => void;
}

async function resolveAccess(
  sources: LlmCredentialSources,
  provider: LlmProvider,
  authKind: LlmAuthKind,
  onFailure?: (failure: LlmProxyFailure) => void,
): Promise<LlmAccess | Response> {
  switch (authKind) {
    case "api-key": {
      const secret = await sources.secrets.getLlm(provider);

      if (secret === undefined) {
        onFailure?.({ kind: "missing_api_key", provider });

        return fail(404, `no LLM secret configured for provider "${provider}"`);
      }

      return { token: secret.value, baseUrl: undefined };
    }
    case "oauth": {
      try {
        const access = await sources.oauth.access(provider);

        if (access === undefined) {
          onFailure?.({ kind: "missing_oauth", provider });

          return fail(404, `no OAuth login for provider "${provider}"`);
        }

        return access;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        console.error(
          `could not refresh the ${provider} OAuth login: ${sanitizeErrorText(message)}`,
        );
        onFailure?.({ kind: "oauth_refresh_failed", provider });

        return fail(502, `could not refresh the ${provider} OAuth login`);
      }
    }
    default: {
      const exhaustive: never = authKind;

      return exhaustive;
    }
  }
}

function withCredentialOrigin(
  upstream: LlmUpstream,
  baseUrl: string | undefined,
): LlmUpstream | Response {
  if (baseUrl === undefined) {
    return upstream;
  }

  const parsed = URL.parse(baseUrl);

  if (parsed === null || parsed.protocol !== "https:") {
    return fail(502, "the OAuth login returned a base URL that is not https");
  }

  return { ...upstream, origin: `https://${parsed.host}` };
}

/**
 * The agent's Pi session points every provider's base URL at `/llm/<provider>` and authenticates
 * with its run token, so provider credentials never leave the daemon. An OAuth token goes in
 * whichever auth header the request used, since Pi already formatted the request for it. A base
 * URL from an OAuth login, such as a Copilot account's endpoint, comes from the daemon's own
 * credential, so it replaces the upstream origin.
 */
export async function proxyLlm(
  sources: LlmCredentialSources,
  { provider, authKind, request, onFailure, onSuccess }: ProxyLlmInput,
): Promise<Response> {
  const catalogUpstream = LLM_UPSTREAMS[provider];
  const pathError = buildTargetUrl(request.url, provider, catalogUpstream);

  if (pathError instanceof Response) {
    return pathError;
  }

  const access = await resolveAccess(sources, provider, authKind, onFailure);

  if (access instanceof Response) {
    return access;
  }

  const upstream = withCredentialOrigin(catalogUpstream, access.baseUrl);

  if (upstream instanceof Response) {
    return upstream;
  }

  const target = buildTargetUrl(request.url, provider, upstream);

  if (target instanceof Response) {
    return target;
  }

  const headers = new Headers(request.headers);

  for (const name of STRIPPED_REQUEST_HEADERS) {
    headers.delete(name);
  }

  applyAuth(
    headers,
    authKind === "oauth" ? "match-request" : upstream.auth,
    request.headers,
    access.token,
  );

  const hasBody = request.body !== null && request.method !== "GET" && request.method !== "HEAD";
  let response: Response;

  try {
    response = await fetch(target, {
      method: request.method,
      headers,
      redirect: "manual",
      signal: request.signal,
      ...(hasBody ? { body: request.body, duplex: "half" } : {}),
    });
  } catch (error) {
    if (request.signal.aborted) {
      throw error;
    }

    const message = error instanceof Error ? error.message : String(error);
    const safeMessage = sanitizeErrorText(message, [access.token]);

    console.error(`upstream request to ${provider} failed: ${safeMessage}`);
    onFailure?.({ kind: "upstream_network_error", provider });

    return fail(502, `upstream request to ${provider} failed: ${safeMessage}`);
  }

  const responseHeaders = new Headers(response.headers);

  for (const name of STRIPPED_RESPONSE_HEADERS) {
    responseHeaders.delete(name);
  }

  if (response.status >= 400) {
    onFailure?.({
      kind: "upstream_http_error",
      provider,
      authKind,
      status: response.status,
    });

    const rawBody = await response.text();
    const safeBody = redactErrorSecrets(rawBody, [access.token]);

    return new Response(safeBody, { status: response.status, headers: responseHeaders });
  }

  onSuccess?.();

  return new Response(response.body, { status: response.status, headers: responseHeaders });
}
