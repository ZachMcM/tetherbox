import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
  RUN_TOKEN_HEADER,
  SECRET_KEY_HEADER,
  secretKeySchema,
  type LlmAuthKind,
  type LlmProvider,
} from "@tetherbox/core";
import type { LlmAccess } from "../credentials/llm-oauth.ts";
import { proxyLlm, type LlmCredentialSources } from "./llm-proxy.ts";

const API_KEY = "sk-ant-api03-real-key";
const OAUTH_TOKEN = "sk-ant-oat01-real-token";
const PLACEHOLDER = "sk-ant-oat01-tetherbox";

interface FetchCall {
  readonly url: URL;
  readonly init: RequestInit;
}

function stubFetch(
  t: TestContext,
  respond: (call: FetchCall) => Response = () => new Response("{}"),
): FetchCall[] {
  const calls: FetchCall[] = [];

  t.mock.method(globalThis, "fetch", async (input: URL | string, init: RequestInit = {}) => {
    const call = { url: new URL(input), init };

    calls.push(call);

    return respond(call);
  });

  return calls;
}

function sentHeaders(call: FetchCall | undefined): Headers {
  assert.ok(call !== undefined, "expected an upstream request");

  return new Headers(call.init.headers);
}

function sources({ apiKey, oauth }: { apiKey?: string; oauth?: LlmAccess }): LlmCredentialSources {
  return {
    secrets: {
      getLlm: async (provider) =>
        apiKey === undefined
          ? undefined
          : { key: secretKeySchema.parse("LLM_KEY"), value: apiKey, provider },
    },
    oauth: { access: async () => oauth },
  };
}

function llmRequest(
  provider: LlmProvider,
  path: string,
  headers: Record<string, string> = {},
): Request {
  return new Request(`http://tetherbox.internal/llm/${provider}${path}`, {
    method: "POST",
    headers: { [RUN_TOKEN_HEADER]: "run-token", ...headers },
    body: "{}",
  });
}

function proxy(
  credentials: LlmCredentialSources,
  provider: LlmProvider,
  authKind: LlmAuthKind,
  request: Request,
): Promise<Response> {
  return proxyLlm(credentials, { provider, authKind, request });
}

describe("proxyLlm", () => {
  it("adds the stored API key and strips the run token and agent auth headers", async (t) => {
    const calls = stubFetch(t);
    const response = await proxy(
      sources({ apiKey: API_KEY }),
      "anthropic",
      "api-key",
      llmRequest("anthropic", "/v1/messages", {
        "x-api-key": "agent-supplied",
        authorization: "Bearer agent-supplied",
        [SECRET_KEY_HEADER]: "GITHUB_TOKEN",
      }),
    );
    const sent = sentHeaders(calls[0]);

    assert.equal(response.status, 200);
    assert.equal(calls[0]?.url.href, "https://api.anthropic.com/v1/messages");
    assert.equal(calls[0]?.init.redirect, "manual");
    assert.equal(sent.get("x-api-key"), API_KEY);
    assert.equal(sent.get("authorization"), null);
    assert.equal(sent.get(RUN_TOKEN_HEADER), null);
    assert.equal(sent.get(SECRET_KEY_HEADER), null);
  });

  it("swaps the agent's placeholder OAuth token for the real one", async (t) => {
    const calls = stubFetch(t);

    await proxy(
      sources({ oauth: { token: OAUTH_TOKEN, baseUrl: undefined } }),
      "anthropic",
      "oauth",
      llmRequest("anthropic", "/v1/messages", { authorization: `Bearer ${PLACEHOLDER}` }),
    );

    assert.equal(sentHeaders(calls[0]).get("authorization"), `Bearer ${OAUTH_TOKEN}`);
  });

  it("returns 404 without calling upstream when no credential is stored", async (t) => {
    const calls = stubFetch(t);
    const response = await proxy(
      sources({}),
      "openai",
      "api-key",
      llmRequest("openai", "/v1/responses"),
    );

    assert.equal(response.status, 404);
    assert.equal(calls.length, 0);
  });

  it("returns 400 for an encoded backslash", async (t) => {
    const calls = stubFetch(t);
    const response = await proxy(
      sources({ apiKey: API_KEY }),
      "anthropic",
      "api-key",
      llmRequest("anthropic", "/v1%5c..%5cadmin"),
    );

    assert.equal(response.status, 400);
    assert.equal(calls.length, 0);
  });

  for (const path of ["/backend-api/../accounts", "/backend-api/%2e%2e/accounts"]) {
    it(`keeps ${path} from leaving the provider's path prefix`, async (t) => {
      const calls = stubFetch(t);
      const response = await proxy(
        sources({ apiKey: API_KEY }),
        "openai-codex",
        "api-key",
        llmRequest("openai-codex", path),
      );

      assert.equal(response.status, 403);
      assert.equal(calls.length, 0);
    });
  }

  it("returns 400 for a route that only starts with the provider name", async (t) => {
    const calls = stubFetch(t);
    const response = await proxy(
      sources({ apiKey: API_KEY }),
      "anthropic",
      "api-key",
      new Request("http://tetherbox.internal/llm/anthropic.evil.com/v1/messages", {
        method: "POST",
        body: "{}",
      }),
    );

    assert.equal(response.status, 400);
    assert.equal(calls.length, 0);
  });

  it("keeps a provider's requests under its path prefix", async (t) => {
    const calls = stubFetch(t);
    const allowed = await proxy(
      sources({ apiKey: API_KEY }),
      "openai-codex",
      "api-key",
      llmRequest("openai-codex", "/backend-api/codex/responses"),
    );
    const blocked = await proxy(
      sources({ apiKey: API_KEY }),
      "openai-codex",
      "api-key",
      llmRequest("openai-codex", "/accounts/me"),
    );

    assert.equal(allowed.status, 200);
    assert.equal(blocked.status, 403);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url.href, "https://chatgpt.com/backend-api/codex/responses");
  });

  it("refuses an OAuth base URL that is not https", async (t) => {
    const calls = stubFetch(t);
    const response = await proxy(
      sources({ oauth: { token: OAUTH_TOKEN, baseUrl: "http://copilot.example.com" } }),
      "github-copilot",
      "oauth",
      llmRequest("github-copilot", "/chat/completions"),
    );

    assert.equal(response.status, 502);
    assert.equal(calls.length, 0);
  });

  it("redacts the credential from an upstream error body", async (t) => {
    stubFetch(t, () => new Response(`invalid key ${API_KEY}`, { status: 401 }));
    const response = await proxy(
      sources({ apiKey: API_KEY }),
      "anthropic",
      "api-key",
      llmRequest("anthropic", "/v1/messages"),
    );
    const body = await response.text();

    assert.equal(response.status, 401);
    assert.doesNotMatch(body, new RegExp(API_KEY));
  });

  it("strips auth and cookie headers from the upstream response", async (t) => {
    stubFetch(
      t,
      () =>
        new Response("{}", {
          headers: {
            "set-cookie": "session=1",
            "www-authenticate": "Bearer",
            "x-api-key": API_KEY,
            "x-request-id": "req_1",
          },
        }),
    );
    const response = await proxy(
      sources({ apiKey: API_KEY }),
      "anthropic",
      "api-key",
      llmRequest("anthropic", "/v1/messages"),
    );

    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(response.headers.get("www-authenticate"), null);
    assert.equal(response.headers.get("x-api-key"), null);
    assert.equal(response.headers.get("x-request-id"), "req_1");
  });
});
