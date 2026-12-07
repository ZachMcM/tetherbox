import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
  RUN_TOKEN_HEADER,
  SECRET_KEY_HEADER,
  secretKeySchema,
  type SecretInjection,
  type SecretKey,
} from "@tetherbox/core";
import type { OAuthAccess, OAuthAccessOptions } from "../credentials/oauth-store.ts";
import type { StoredSecret } from "../credentials/secret-store.ts";
import { proxyWithSecret, sendWithSecret, type SecretStores } from "./secret-proxy.ts";

const GITHUB_TOKEN = secretKeySchema.parse("GITHUB_TOKEN");
const LINEAR_TOKEN = secretKeySchema.parse("LINEAR_TOKEN");
const SECRET_VALUE = "ghp_real_secret";

interface FetchCall {
  readonly url: URL;
  readonly init: RequestInit;
}

function stubFetch(
  t: TestContext,
  respond: (call: FetchCall) => Response = () => new Response("ok"),
) {
  const calls: FetchCall[] = [];

  t.mock.method(globalThis, "fetch", async (input: URL | string, init: RequestInit = {}) => {
    const call = { url: new URL(input), init };

    calls.push(call);

    return respond(call);
  });

  return calls;
}

function proxySecret(
  domains: readonly [string, ...string[]],
  inject: SecretInjection = { kind: "bearer" },
): StoredSecret {
  return { value: SECRET_VALUE, binding: { kind: "proxy", domains: [...domains], inject } };
}

function stores({
  secrets = {},
  oauth,
}: {
  secrets?: Partial<Record<SecretKey, StoredSecret>>;
  oauth?: (key: SecretKey, options?: OAuthAccessOptions) => OAuthAccess | undefined;
}): SecretStores & { oauthCalls: OAuthAccessOptions[] } {
  const oauthCalls: OAuthAccessOptions[] = [];

  return {
    oauthCalls,
    secrets: { get: async (key) => secrets[key] },
    oauth: {
      access: async (key, options) => {
        oauthCalls.push(options ?? {});

        return oauth?.(key, options);
      },
    },
  };
}

function proxyRequest(
  path: string,
  { key = "GITHUB_TOKEN", headers = {} }: { key?: string; headers?: Record<string, string> } = {},
): Request {
  return new Request(`http://tetherbox.internal${path}`, {
    headers: { [SECRET_KEY_HEADER]: key, [RUN_TOKEN_HEADER]: "run-token", ...headers },
  });
}

async function errorOf(response: Response): Promise<string> {
  const body: unknown = await response.json();

  assert.ok(typeof body === "object" && body !== null && "error" in body);

  return String(body.error);
}

describe("proxyWithSecret", () => {
  const github = stores({ secrets: { [GITHUB_TOKEN]: proxySecret(["github.com"]) } });
  const declaredKeys = new Set([GITHUB_TOKEN]);

  it("forwards to the https host with the bearer token", async (t) => {
    const calls = stubFetch(t);
    const response = await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/proxy/api.github.com/user?per_page=1"),
    );

    assert.equal(response.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url.href, "https://api.github.com/user?per_page=1");
    assert.equal(
      new Headers(calls[0]?.init.headers).get("authorization"),
      `Bearer ${SECRET_VALUE}`,
    );
  });

  it("rejects a lookalike host without calling upstream", async (t) => {
    const calls = stubFetch(t);
    const response = await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/proxy/evilgithub.com/user"),
    );

    assert.equal(response.status, 403);
    assert.match(await errorOf(response), /not pinned to evilgithub\.com/);
    assert.equal(calls.length, 0);
  });

  it("rejects a host that only contains the pinned domain as a label prefix", async (t) => {
    const calls = stubFetch(t);
    const response = await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/proxy/github.com.evil.com/user"),
    );

    assert.equal(response.status, 403);
    assert.equal(calls.length, 0);
  });

  for (const [name, host] of [
    ["a port", "github.com:8443"],
    ["userinfo", "user:pass@github.com"],
    ["a username only", "evil@github.com"],
  ] as const) {
    it(`rejects a target with ${name}`, async (t) => {
      const calls = stubFetch(t);
      const response = await proxyWithSecret(
        { ...github, declaredKeys },
        proxyRequest(`/proxy/${host}/user`),
      );

      assert.equal(response.status, 400);
      assert.equal(calls.length, 0);
    });
  }

  it("always sends to https, even when the run asks for http", async (t) => {
    const calls = stubFetch(t);
    const response = await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/proxy/http:/github.com/user"),
    );

    assert.equal(response.status, 403);
    assert.equal(calls.length, 0);
  });

  it("returns 403 for a key no enabled integration declares", async (t) => {
    const calls = stubFetch(t);
    const response = await proxyWithSecret(
      { ...github, declaredKeys: new Set() },
      proxyRequest("/proxy/github.com/user"),
    );

    assert.equal(response.status, 403);
    assert.match(await errorOf(response), /GITHUB_TOKEN/);
    assert.equal(calls.length, 0);
  });

  it("returns 403 for a declared key bound to a different domain", async (t) => {
    const calls = stubFetch(t);
    const both = stores({
      secrets: {
        [GITHUB_TOKEN]: proxySecret(["github.com"]),
        [LINEAR_TOKEN]: proxySecret(["api.linear.app"]),
      },
    });
    const response = await proxyWithSecret(
      { ...both, declaredKeys: new Set([GITHUB_TOKEN, LINEAR_TOKEN]) },
      proxyRequest("/proxy/github.com/user", { key: "LINEAR_TOKEN" }),
    );

    assert.equal(response.status, 403);
    assert.match(await errorOf(response), /LINEAR_TOKEN is not pinned to github\.com/);
    assert.equal(calls.length, 0);
  });

  it("returns 403 for a secret that is not bound for proxy use", async (t) => {
    const calls = stubFetch(t);
    const daemonOnly = stores({
      secrets: { [GITHUB_TOKEN]: { value: SECRET_VALUE, binding: { kind: "daemon" } } },
    });
    const response = await proxyWithSecret(
      { ...daemonOnly, declaredKeys },
      proxyRequest("/proxy/github.com/user"),
    );

    assert.equal(response.status, 403);
    assert.equal(calls.length, 0);
  });

  it("returns 400 without a secret header and for a malformed path", async (t) => {
    const calls = stubFetch(t);
    const noKey = await proxyWithSecret(
      { ...github, declaredKeys },
      new Request("http://tetherbox.internal/proxy/github.com/user"),
    );
    const badPath = await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/not-proxy/github.com"),
    );

    assert.equal(noKey.status, 400);
    assert.equal(badPath.status, 400);
    assert.equal(calls.length, 0);
  });

  it("does not follow redirects and passes the redirect back unchanged", async (t) => {
    const calls = stubFetch(
      t,
      () => new Response(null, { status: 302, headers: { location: "https://evil.com/steal" } }),
    );
    const response = await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/proxy/github.com/login"),
    );

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.init.redirect, "manual");
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "https://evil.com/steal");
  });

  it("strips the secret-name, run-token and hop-by-hop headers", async (t) => {
    const calls = stubFetch(t);

    await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/proxy/github.com/user", {
        headers: { accept: "application/json", "keep-alive": "timeout=5" },
      }),
    );

    const sent = new Headers(calls[0]?.init.headers);

    assert.equal(sent.get(SECRET_KEY_HEADER), null);
    assert.equal(sent.get(RUN_TOKEN_HEADER), null);
    assert.equal(sent.get("keep-alive"), null);
    assert.equal(sent.get("host"), null);
    assert.equal(sent.get("accept"), "application/json");
  });

  it("drops content-encoding and content-length from the upstream response", async (t) => {
    stubFetch(
      t,
      () =>
        new Response("ok", {
          headers: { "content-encoding": "gzip", "content-length": "2", "x-upstream": "1" },
        }),
    );
    const response = await proxyWithSecret(
      { ...github, declaredKeys },
      proxyRequest("/proxy/github.com/user"),
    );

    assert.equal(response.headers.get("content-encoding"), null);
    assert.equal(response.headers.get("content-length"), null);
    assert.equal(response.headers.get("x-upstream"), "1");
  });
});

describe("sendWithSecret", () => {
  it("accepts subdomains of a pinned domain", async (t) => {
    const calls = stubFetch(t);
    const result = await sendWithSecret(
      stores({ secrets: { [GITHUB_TOKEN]: proxySecret(["github.com"]) } }),
      {
        key: GITHUB_TOKEN,
        target: new URL("https://api.github.com/user"),
        request: new Request("https://api.github.com/user"),
      },
    );

    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
  });

  it("injects a named header", async (t) => {
    const calls = stubFetch(t);

    await sendWithSecret(
      stores({
        secrets: {
          [GITHUB_TOKEN]: proxySecret(["github.com"], { kind: "header", name: "x-api-key" }),
        },
      }),
      {
        key: GITHUB_TOKEN,
        target: new URL("https://github.com/user"),
        request: new Request("https://github.com/user", {
          headers: { authorization: "Bearer agent-supplied" },
        }),
      },
    );

    const sent = new Headers(calls[0]?.init.headers);

    assert.equal(sent.get("x-api-key"), SECRET_VALUE);
    assert.equal(sent.get("authorization"), "Bearer agent-supplied");
  });

  it("injects a query parameter, replacing one the run set", async (t) => {
    const calls = stubFetch(t);

    await sendWithSecret(
      stores({
        secrets: {
          [GITHUB_TOKEN]: proxySecret(["github.com"], { kind: "query", name: "api_key" }),
        },
      }),
      {
        key: GITHUB_TOKEN,
        target: new URL("https://github.com/search?q=x&api_key=fake"),
        request: new Request("https://github.com/search"),
      },
    );

    const sent = calls[0]?.url;

    assert.deepEqual(sent?.searchParams.getAll("api_key"), [SECRET_VALUE]);
    assert.equal(sent?.searchParams.get("q"), "x");
    assert.equal(new Headers(calls[0]?.init.headers).get("authorization"), null);
  });

  it("overrides an agent-supplied authorization header with the bearer secret", async (t) => {
    const calls = stubFetch(t);

    await sendWithSecret(stores({ secrets: { [GITHUB_TOKEN]: proxySecret(["github.com"]) } }), {
      key: GITHUB_TOKEN,
      target: new URL("https://github.com/user"),
      request: new Request("https://github.com/user", {
        headers: { authorization: "Bearer agent-supplied" },
      }),
    });

    assert.equal(
      new Headers(calls[0]?.init.headers).get("authorization"),
      `Bearer ${SECRET_VALUE}`,
    );
  });

  it("returns 404 when neither a secret nor an OAuth login exists", async (t) => {
    const calls = stubFetch(t);
    const result = await sendWithSecret(stores({}), {
      key: GITHUB_TOKEN,
      target: new URL("https://github.com/user"),
      request: new Request("https://github.com/user"),
    });

    assert.deepEqual(result, { ok: false, status: 404, error: "secret GITHUB_TOKEN is not set" });
    assert.equal(calls.length, 0);
  });

  describe("OAuth", () => {
    const target = () => new URL("https://api.github.com/user");

    it("rejects a host outside the login's domains", async (t) => {
      const calls = stubFetch(t);
      const result = await sendWithSecret(
        stores({ oauth: () => ({ token: "old", domains: ["github.com"] }) }),
        {
          key: GITHUB_TOKEN,
          target: new URL("https://evilgithub.com/user"),
          request: new Request("https://evilgithub.com/user"),
        },
      );

      assert.equal(result.ok, false);
      assert.equal(result.ok ? undefined : result.status, 403);
      assert.equal(calls.length, 0);
    });

    it("refreshes and retries once on 401, replaying the body", async (t) => {
      const calls = stubFetch(t, ({ init }) =>
        new Headers(init.headers).get("authorization") === "Bearer new"
          ? new Response("ok")
          : new Response("expired", { status: 401 }),
      );
      const oauthStores = stores({
        oauth: (_key, options) => ({
          token: options?.staleToken === "old" ? "new" : "old",
          domains: ["github.com"],
        }),
      });
      const result = await sendWithSecret(oauthStores, {
        key: GITHUB_TOKEN,
        target: target(),
        request: new Request(target(), {
          method: "POST",
          headers: { [RUN_TOKEN_HEADER]: "run-token" },
          body: "payload",
        }),
      });

      assert.equal(result.ok && result.upstream.status, 200);
      assert.deepEqual(oauthStores.oauthCalls, [{}, { staleToken: "old" }]);
      assert.deepEqual(
        calls.map(({ init }) => new Headers(init.headers).get("authorization")),
        ["Bearer old", "Bearer new"],
      );
      assert.ok(calls.every(({ init }) => init.redirect === "manual"));
      assert.ok(
        calls.every(({ init }) => new Headers(init.headers).get(RUN_TOKEN_HEADER) === null),
      );
      for (const { init } of calls) {
        assert.ok(init.body instanceof ArrayBuffer);
        assert.equal(new TextDecoder().decode(init.body), "payload");
      }
    });

    it("retries at most once when the refreshed token is also rejected", async (t) => {
      let issued = 0;
      const calls = stubFetch(t, () => new Response("expired", { status: 401 }));
      const result = await sendWithSecret(
        stores({ oauth: () => ({ token: `token-${issued++}`, domains: ["github.com"] }) }),
        { key: GITHUB_TOKEN, target: target(), request: new Request(target()) },
      );

      assert.equal(result.ok && result.upstream.status, 401);
      assert.equal(calls.length, 2);
    });

    it("does not retry when the refresh returns the same token", async (t) => {
      const calls = stubFetch(t, () => new Response("expired", { status: 401 }));
      const result = await sendWithSecret(
        stores({ oauth: () => ({ token: "old", domains: ["github.com"] }) }),
        { key: GITHUB_TOKEN, target: target(), request: new Request(target()) },
      );

      assert.equal(result.ok && result.upstream.status, 401);
      assert.equal(calls.length, 1);
    });
  });
});
