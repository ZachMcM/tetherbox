---
name: write-module
description: Write a TypeScript module in the integrations directory for a service's HTTP API, including reverse-engineering an undocumented one.
---

# Writing a TypeScript module

Call `list_integrations` to check for a starter. Write `modules/<name>/index.ts` in the integrations directory when no starter or hosted MCP server fits, or when a service exposes an HTTP/REST/RPC API you can call directly without installing a CLI. Keep credentials behind the daemon's domain-pinned proxy.

If the API is undocumented, learn the hostname and auth scheme from vendor docs, OpenAPI specs, or unauthenticated responses. Write the initial module and manifest, then finish setup before probing authenticated endpoints.

## Stay within the 1 GB RAM VM budget

Tetherbox runs on a 1 GB RAM VPS. Write modules as thin remote clients that make HTTP/REST/RPC calls to external services or the user's workstation, keep responses bounded, and avoid heavy local compute or persistent background daemons on the VM. If a task requires heavier local compute, large in-memory data, extra runtimes, or more than 1 GB RAM, stop, explain the resource impact to the user, and confirm before building it.

## Runtime rules

- Each module lives at `modules/<name>/index.ts` inside the integrations directory (not the bot working directory), where `<name>` is a lowercase slug.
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
            text: `Missing ${SECRET_KEY}. Call request_setup for module/example.`,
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

## Module types

These are the types `@tetherbox/core` exports for modules. Import them with `import type`, as the example does. Type stripping erases that import, so it works without the package's `.d.ts` files on disk. Do not search for those files or copy these types into the module. `BotId` is a branded string.

```ts
interface JsonSchemaObject {
  type: "object";
  properties: Record<string, unknown>;
  required?: readonly string[] | undefined;
  additionalProperties?: boolean | undefined;
}

type ModuleToolResult = { kind: "text"; text: string } | { kind: "json"; value: unknown };

interface ModuleContext {
  botId: BotId;
  config: Readonly<Record<string, string>>;
  fetchWithSecret(secretKey: string, url: string | URL, init?: RequestInit): Promise<Response>;
  hasSecret(secretKey: string): Promise<boolean>;
}

interface ModuleTool {
  name: string;
  description: string;
  parameters: JsonSchemaObject;
  execute(params: unknown, ctx: ModuleContext): Promise<ModuleToolResult>;
}

interface TetherboxModule {
  name: string;
  description: string;
  requiredSecrets: readonly string[];
  tools: readonly ModuleTool[];
}
```

## Auth and secrets

Secrets never enter the agent process. The daemon injects them on the Unix socket proxy only when the target host matches the secret's pinned domains.

Use `ctx.fetchWithSecret(key, url, init)` with an HTTPS URL inside tool handlers. Pin the narrowest hostname the API needs. Keep credentials out of requests you build by hand, chat, memory, and files.

The proxy only injects secrets that the manifest of an integration enabled in this bot declares. List every key from `requiredSecrets` in the manifest's `secrets`. The user sets each one on the module's integration page, which the `request_setup` card links to.

## Manifest

Write `modules/<name>/integration.json` next to `index.ts` in the integrations directory. The integration page uses it to show the module's setup fields. Do not include `id` or `kind`; the directory path sets both.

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

- For an API that signs in with OAuth2 and the user's own OAuth app, declare an `oauth` secret. The integration page collects the app's client ID and secret (stored as `<KEY>_CLIENT_ID` and `<KEY>_CLIENT_SECRET`) and runs the sign-in. The proxy sends the access token as a bearer token only to `domains`, and refreshes it when it expires.

```json
{
  "name": "Example",
  "secrets": [
    {
      "kind": "oauth",
      "key": "EXAMPLE_OAUTH",
      "authorizationUrl": "https://example.com/oauth/authorize",
      "tokenUrl": "https://example.com/oauth/token",
      "scopes": ["read"],
      "domains": ["api.example.com"]
    }
  ]
}
```

- Add `"extraAuthParams"` to an `oauth` secret for extra authorization URL parameters, such as `{ "access_type": "offline" }` when the provider needs it to issue a refresh token.
- Declare a `connectionCheck` when possible. Add `"setupNote"` for any manual step the user must do outside Tetherbox.

## Finish setup

1. Check that Node can import the module. Run `validate_bot` and fix any reported issues.
2. Call `request_setup` with `ref: { kind: "module", id: "<name>" }` and a one-sentence `reason`. End your turn.
3. When the user confirms setup, call `check_secret` for each required key and confirm its binding is `proxy` or `oauth`. Test a read-only HTTPS endpoint with `fetch_with_secret`. If the binding or pinned host is wrong, call `request_setup` again.
4. Check status codes, pagination, and response shapes. For redirects, inspect the `location` header since the proxy leaves redirects to you. Fix the module when responses differ from what it expects.
