---
name: write-module
description: Write a TypeScript module for a service's HTTP API, including reverse-engineering an undocumented one.
---

# Writing a TypeScript module

Write `modules/<name>/index.ts` in the integrations directory when a service has no suitable starter, hosted MCP server, or headless CLI. Keep credentials behind the daemon's domain-pinned proxy.

If the API is undocumented, learn the hostname and auth scheme from vendor docs, OpenAPI specs, or unauthenticated responses. Write the initial module and manifest, then finish setup before probing authenticated endpoints.

## Runtime rules

- Each module lives at `modules/<name>/index.ts`, where `<name>` is a lowercase slug.
- Modules load with Node's built-in type stripping outside any npm package.
- Only use `import type` from `@tetherbox/core`. Do not add runtime npm imports; use Node built-ins and `ModuleContext` instead.
- Tool names are registered as `<module.name>_<tool.name>`.
- New or edited modules take effect on the next turn after this turn ends.

## Module shape

```ts
import type { TetherboxModule } from "@tetherbox/core";

const SECRET_KEY = "EXAMPLE_API_KEY";

export default {
  name: "example",
  description: "Read and update Example resources.",
  requiredSecrets: [SECRET_KEY],
  tools: [
    {
      name: "list_items",
      description: "List items from Example.",
      parameters: {
        type: "object",
        properties: {
          limit: { type: "number" },
        },
        additionalProperties: false,
      },
      async execute(params, ctx) {
        if (!(await ctx.hasSecret(SECRET_KEY))) {
          return {
            kind: "text",
            text: `Missing ${SECRET_KEY}. Call show_setup_link for module/example.`,
          };
        }

        const { limit = 20 } = (params ?? {}) as { limit?: number };
        const response = await ctx.fetchWithSecret(
          SECRET_KEY,
          `https://api.example.com/v1/items?limit=${encodeURIComponent(String(limit))}`,
        );

        if (!response.ok) {
          throw new Error(`Example API returned ${response.status}: ${await response.text()}`);
        }

        return { kind: "json", value: await response.json() };
      },
    },
  ],
} satisfies TetherboxModule;
```

`execute(params, ctx)` returns either `{ kind: "text", text: string }` or `{ kind: "json", value: unknown }`.

## Auth and secrets

Secrets never enter the agent process. The daemon injects them on the Unix socket proxy only when the target host matches the secret's pinned domains.

Use `ctx.fetchWithSecret(key, url, init)` with an HTTPS URL inside tool handlers. Pin the narrowest hostname the API needs. Keep credentials out of requests you build by hand, chat, memory, and files. For a custom OAuth2 login, give the user the secret key, authorization and token URLs, API hostname, and scopes to enter under [Integrations → Credentials](/integrations/credentials).

## Manifest

Write `modules/<name>/integration.json` next to `index.ts`. The integration page uses it to show the module's setup fields. Do not include `id` or `kind`; the directory path sets both.

```json
{
  "name": "Example",
  "secrets": [
    {
      "kind": "fixed",
      "key": "EXAMPLE_API_KEY",
      "binding": {
        "kind": "proxy",
        "domains": ["api.example.com"],
        "inject": { "kind": "bearer" }
      }
    }
  ]
}
```

- List every secret the module reads. `inject` is `{ "kind": "bearer" }`, `{ "kind": "header", "name": "<Header-Name>" }`, or `{ "kind": "query", "name": "<param>" }`.
- When the user picks the API host (a self-hosted instance, for example), declare it as a config field and use a `prompt-domain` secret that reads its domain from that field:

```json
{
  "name": "Example",
  "configFields": [
    {
      "key": "baseUrl",
      "kind": "url",
      "prompt": "Example base URL",
      "placeholder": "https://example.com"
    }
  ],
  "secrets": [
    {
      "kind": "prompt-domain",
      "key": "EXAMPLE_TOKEN",
      "inject": { "kind": "bearer" },
      "domainPrompt": "Hostname for your Example instance",
      "domainPlaceholder": "example.com",
      "fromConfigUrl": { "integrationId": "<name>", "key": "baseUrl" }
    }
  ]
}
```

- Declare a `connectionCheck` when possible. Add `"setupNote"` for any manual step the user must do outside Tetherbox.

## Finish setup

1. Check that Node can import the module. Run `validate_profile` and fix any reported issues.
2. Call `show_setup_link` with `target: { kind: "integration", ref: { kind: "module", id: "<name>" } }` and a one-sentence `reason`. End your turn.
3. When the user confirms setup, call `check_secret` for each required key and confirm its binding is `proxy` or `oauth`. Test a read-only HTTPS endpoint with `fetch_with_secret`. If the binding or pinned host is wrong, show the setup link again.
4. Check status codes, pagination, and response shapes. For redirects, inspect the `location` header since the proxy leaves redirects to you. Fix the module when responses differ from what it expects.
