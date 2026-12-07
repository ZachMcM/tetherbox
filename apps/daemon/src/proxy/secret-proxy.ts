import {
  matchesPinnedDomain,
  RUN_TOKEN_HEADER,
  SECRET_KEY_HEADER,
  secretKeySchema,
  undeclaredSecretMessage,
  type SecretKey,
} from "@tetherbox/core";
import type { OAuthStore } from "../credentials/oauth-store.ts";
import type { SecretStore } from "../credentials/secret-store.ts";

const HOP_BY_HOP_HEADERS = ["connection", "host", "keep-alive", "transfer-encoding", "upgrade"];
const PROXY_PATH = /^\/proxy\/([^/]+)(\/.*)?$/;
const BARE_HTTPS_TARGET_ERROR = "target must be a bare https host";

export interface SecretStores {
  readonly secrets: Pick<SecretStore, "get">;
  readonly oauth: Pick<OAuthStore, "access">;
}

export interface SecretProxyDeps extends SecretStores {
  readonly declaredKeys: ReadonlySet<SecretKey>;
}

type SecretRequestResult =
  | { ok: true; upstream: Response }
  | { ok: false; status: number; error: string };

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

function stripProxyHeaders(headers: Headers): Headers {
  const cleaned = new Headers(headers);

  for (const name of [...HOP_BY_HOP_HEADERS, SECRET_KEY_HEADER, RUN_TOKEN_HEADER]) {
    cleaned.delete(name);
  }

  return cleaned;
}

function isBareHttpsTarget(target: URL): boolean {
  return (
    target.protocol === "https:" &&
    target.username === "" &&
    target.password === "" &&
    target.port === ""
  );
}

function wrapUpstream(upstream: Response): Response {
  const responseHeaders = new Headers(upstream.headers);

  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

/**
 * Forwards `/proxy/<host>/<path>` to `https://<host>/<path>`, injecting the VM's secret or
 * OAuth2 bearer token named in `x-tetherbox-secret` only when an enabled integration declares that
 * key and `<host>` is one of its pinned domains.
 */
export async function proxyWithSecret(
  { secrets, oauth, declaredKeys }: SecretProxyDeps,
  request: Request,
): Promise<Response> {
  const url = new URL(request.url);
  const match = PROXY_PATH.exec(url.pathname);
  const key = secretKeySchema.safeParse(request.headers.get(SECRET_KEY_HEADER));

  if (match === null || match[1] === undefined) {
    return fail(400, "expected /proxy/<host>/<path>");
  }

  if (!key.success) {
    return fail(400, `missing or invalid ${SECRET_KEY_HEADER} header`);
  }

  const target = URL.parse(`https://${match[1]}${match[2] ?? "/"}${url.search}`);

  if (target === null || !isBareHttpsTarget(target)) {
    return fail(400, BARE_HTTPS_TARGET_ERROR);
  }

  if (!declaredKeys.has(key.data)) {
    return fail(403, undeclaredSecretMessage(key.data));
  }

  const result = await sendWithSecret({ secrets, oauth }, { key: key.data, target, request });

  return result.ok ? wrapUpstream(result.upstream) : fail(result.status, result.error);
}

/**
 * Sends `request` to `target` with the VM's secret or OAuth2 bearer token for `key` injected, only
 * when `target`'s host is one of that secret's pinned domains. Callers check that `key` is declared.
 */
export async function sendWithSecret(
  { secrets, oauth }: SecretStores,
  {
    key,
    target,
    request,
    signal = null,
  }: { key: SecretKey; target: URL; request: Request; signal?: AbortSignal | null },
): Promise<SecretRequestResult> {
  if (!isBareHttpsTarget(target)) {
    return { ok: false, status: 400, error: BARE_HTTPS_TARGET_ERROR };
  }

  const secret = await secrets.get(key);

  if (secret !== undefined) {
    if (secret.binding.kind !== "proxy") {
      return { ok: false, status: 403, error: `secret ${key} is not bound for proxy use` };
    }

    if (!matchesPinnedDomain(target.hostname, secret.binding.domains)) {
      return { ok: false, status: 403, error: `secret ${key} is not pinned to ${target.hostname}` };
    }

    const headers = stripProxyHeaders(request.headers);
    const { inject } = secret.binding;

    switch (inject.kind) {
      case "bearer":
        headers.set("authorization", `Bearer ${secret.value}`);
        break;
      case "header":
        headers.set(inject.name, secret.value);
        break;
      case "query":
        target.searchParams.set(inject.name, secret.value);
        break;
      default: {
        const exhaustive: never = inject;

        return exhaustive;
      }
    }

    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.body,
      duplex: "half",
      redirect: "manual",
      signal,
    });

    return { ok: true, upstream };
  }

  const oauthAccess = await oauth.access(key);

  if (oauthAccess === undefined) {
    return { ok: false, status: 404, error: `secret ${key} is not set` };
  }

  if (!matchesPinnedDomain(target.hostname, oauthAccess.domains)) {
    return { ok: false, status: 403, error: `secret ${key} is not pinned to ${target.hostname}` };
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD" && request.body !== null;
  const bodyBuffer = hasBody ? await request.arrayBuffer() : undefined;
  const sendWithToken = (token: string) => {
    const headers = stripProxyHeaders(request.headers);

    headers.set("authorization", `Bearer ${token}`);

    return fetch(target, {
      method: request.method,
      headers,
      ...(bodyBuffer !== undefined ? { body: bodyBuffer } : {}),
      redirect: "manual",
      signal,
    });
  };

  let upstream = await sendWithToken(oauthAccess.token);

  if (upstream.status === 401) {
    const refreshed = await oauth.access(key, {
      staleToken: oauthAccess.token,
    });

    if (refreshed !== undefined && refreshed.token !== oauthAccess.token) {
      await upstream.body?.cancel();
      upstream = await sendWithToken(refreshed.token);
    }
  }

  return { ok: true, upstream };
}
