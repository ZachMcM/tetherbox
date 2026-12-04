import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { integrationSchema, secretKeySchema, type IntegrationInput } from "@tetherbox/core";
import { AgentProcessRunner } from "../clis/agent-process.ts";
import type { StoredSecret } from "../credentials/secret-store.ts";
import type { SecretStores } from "../proxy/secret-proxy.ts";
import { checkConnection } from "./connection-check.ts";

const API_KEY = secretKeySchema.parse("EXAMPLE_API_KEY");

const MANIFEST = {
  id: "example",
  kind: "module",
  name: "Example",
  secrets: [
    {
      kind: "fixed",
      key: API_KEY,
      binding: { kind: "proxy", domains: ["example.com"], inject: { kind: "bearer" } },
    },
  ],
  connectionCheck: {
    kind: "http-secret",
    url: "https://api.example.com/v1/me",
    secretKey: API_KEY,
  },
} satisfies IntegrationInput;

function issuePaths(manifest: unknown): string[] {
  const result = integrationSchema.safeParse(manifest);

  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

function storesWith(secret: StoredSecret | undefined): SecretStores {
  return {
    secrets: { get: async (key) => (key === API_KEY ? secret : undefined) },
    oauth: { access: async () => undefined },
  };
}

function storedKey(domains: [string, ...string[]]): StoredSecret {
  return { value: "sk-test", binding: { kind: "proxy", domains, inject: { kind: "bearer" } } };
}

const STORED_KEY = storedKey(["example.com"]);

function runCheck(stores: SecretStores) {
  return checkConnection({
    integration: integrationSchema.parse(MANIFEST),
    input: { config: {} },
    runner: new AgentProcessRunner(undefined),
    stores,
  });
}

function mockUpstream(status: number) {
  return mock.method(globalThis, "fetch", async () => new Response(null, { status }));
}

afterEach(() => {
  mock.restoreAll();
});

test("http-secret check accepts a declared secret whose domains cover the URL host", () => {
  assert.deepEqual(issuePaths(MANIFEST), []);
});

test("http-secret check rejects a secret the manifest does not declare", () => {
  assert.deepEqual(
    issuePaths({
      ...MANIFEST,
      connectionCheck: { ...MANIFEST.connectionCheck, secretKey: "OTHER_API_KEY" },
    }),
    ["connectionCheck.secretKey"],
  );
});

test("http-secret check rejects a prompt-domain secret", () => {
  assert.deepEqual(
    issuePaths({
      ...MANIFEST,
      secrets: [
        {
          kind: "prompt-domain",
          key: API_KEY,
          inject: { kind: "bearer" },
          domainPrompt: "API host",
          domainPlaceholder: "api.example.com",
        },
      ],
    }),
    ["connectionCheck.secretKey"],
  );
});

test("http-secret check rejects a URL outside the secret's pinned domains", () => {
  assert.deepEqual(
    issuePaths({
      ...MANIFEST,
      connectionCheck: { ...MANIFEST.connectionCheck, url: "https://example.org/v1/me" },
    }),
    ["connectionCheck.url"],
  );
});

test("http-secret check rejects non-https URLs and URLs with a port", () => {
  for (const url of ["http://api.example.com/v1/me", "https://api.example.com:8443/v1/me"]) {
    assert.deepEqual(
      issuePaths({ ...MANIFEST, connectionCheck: { ...MANIFEST.connectionCheck, url } }),
      ["connectionCheck.url"],
    );
  }
});

test("http-secret check sends the stored key to the URL and passes on 2xx", async () => {
  const fetchMock = mockUpstream(200);

  assert.deepEqual(await runCheck(storesWith(STORED_KEY)), { ok: true });

  const [target, init] = fetchMock.mock.calls[0]?.arguments ?? [];

  assert.equal(String(target), "https://api.example.com/v1/me");
  assert.equal(new Headers(init?.headers).get("authorization"), "Bearer sk-test");
});

test("http-secret check fails when the upstream rejects the credential", async () => {
  for (const status of [401, 403]) {
    mockUpstream(status);

    assert.deepEqual(await runCheck(storesWith(STORED_KEY)), {
      ok: false,
      error: `api.example.com rejected EXAMPLE_API_KEY (HTTP ${status})`,
    });
    mock.restoreAll();
  }
});

test("http-secret check fails on a non-2xx status such as a login redirect", async () => {
  mockUpstream(302);

  assert.deepEqual(await runCheck(storesWith(STORED_KEY)), {
    ok: false,
    error: "HTTP 302 from api.example.com",
  });
});

test("http-secret check fails without calling upstream when the secret is not set", async () => {
  const fetchMock = mockUpstream(200);

  assert.deepEqual(await runCheck(storesWith(undefined)), {
    ok: false,
    error: "secret EXAMPLE_API_KEY is not set",
  });
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("http-secret check refuses a stored secret pinned to other domains", async () => {
  const fetchMock = mockUpstream(200);

  assert.deepEqual(await runCheck(storesWith(storedKey(["other.com"]))), {
    ok: false,
    error: "secret EXAMPLE_API_KEY is not pinned to api.example.com",
  });
  assert.equal(fetchMock.mock.callCount(), 0);
});
