import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hostnameSchema, matchesPinnedDomain, proxySecretBindingSchema } from "./secrets.ts";

describe("matchesPinnedDomain", () => {
  const domains = ["github.com", "api.linear.app"];

  for (const host of ["github.com", "api.github.com", "uploads.api.github.com", "api.linear.app"]) {
    it(`matches ${host}`, () => {
      assert.equal(matchesPinnedDomain(host, domains), true);
    });
  }

  for (const host of [
    "evilgithub.com",
    "github.com.evil.com",
    "github.com.",
    "githubXcom",
    "linear.app",
    "evilapi.linear.app",
    "com",
    "",
  ]) {
    it(`rejects ${JSON.stringify(host)}`, () => {
      assert.equal(matchesPinnedDomain(host, domains), false);
    });
  }

  it("matches nothing when no domains are pinned", () => {
    assert.equal(matchesPinnedDomain("github.com", []), false);
  });
});

describe("hostnameSchema", () => {
  for (const host of ["github.com", "api.github.com", "a-b.example.co"]) {
    it(`accepts ${host}`, () => {
      assert.equal(hostnameSchema.safeParse(host).success, true);
    });
  }

  for (const host of [
    "GitHub.com",
    "github.com:443",
    "user@github.com",
    "https://github.com",
    "*.github.com",
    ".github.com",
    "github.com.",
    "github",
    "127.0.0.1",
    "-bad.com",
  ]) {
    it(`rejects ${host}`, () => {
      assert.equal(hostnameSchema.safeParse(host).success, false);
    });
  }
});

describe("proxySecretBindingSchema", () => {
  it("requires at least one pinned domain", () => {
    const result = proxySecretBindingSchema.safeParse({
      kind: "proxy",
      domains: [],
      inject: { kind: "bearer" },
    });

    assert.equal(result.success, false);
  });

  it("rejects a wildcard or IP pinned domain", () => {
    for (const domain of ["*.github.com", "10.0.0.1"]) {
      const result = proxySecretBindingSchema.safeParse({
        kind: "proxy",
        domains: [domain],
        inject: { kind: "bearer" },
      });

      assert.equal(result.success, false, domain);
    }
  });

  it("rejects a header name with spaces or colons", () => {
    for (const name of ["x api key", "x-api-key:", ""]) {
      const result = proxySecretBindingSchema.safeParse({
        kind: "proxy",
        domains: ["github.com"],
        inject: { kind: "header", name },
      });

      assert.equal(result.success, false, name);
    }
  });
});
