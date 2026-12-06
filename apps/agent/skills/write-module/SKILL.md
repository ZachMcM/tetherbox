---
name: write-module
description: Write a TypeScript module in the integrations directory for a service's HTTP API, including reverse-engineering an undocumented one.
---

# Writing a TypeScript module

Call `list_integrations` first to check for a starter. Write `modules/<name>/index.ts` in the integrations directory for an HTTP/REST/RPC API when no starter or hosted MCP server fits. Keep credentials behind the daemon's domain-pinned proxy.

For an undocumented API, learn the hostname and auth scheme from vendor docs, OpenAPI specs, or unauthenticated responses, write the initial module and manifest, and finish setup before probing authenticated endpoints.

## Runtime rules

- Path: `modules/<name>/index.ts` in the integrations directory (`<name>` is a lowercase slug).
- Loaded with Node's built-in type stripping outside any npm package.
- Only `import type` from `@tetherbox/core`. No runtime npm imports; use Node built-ins and `ModuleContext`.
- Tools register as `<module.name>_<tool.name>` and run in codemode as `tools.<module.name>_<tool.name>(args)`.
- New or edited modules take effect on the next turn.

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

## Module types

Import these from `@tetherbox/core` with `import type` (type stripping erases the import, so no `.d.ts` files are needed on disk; do not copy them into the module). `BotId` is a branded string.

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

Secrets never enter the agent process. Use `ctx.fetchWithSecret(key, url, init)` with an HTTPS URL pinned to the narrowest required hostname. Every key in `requiredSecrets` must be declared in the manifest's `secrets`.

## Manifest

Write `modules/<name>/integration.json` next to `index.ts`. Omit `id` and `kind`; the directory path sets both.

**Fixed-domain secret** (`inject` is `{ "kind": "bearer" }`, `{ "kind": "header", "name": "<Header-Name>" }`, or `{ "kind": "query", "name": "<param>" }`):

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

**User-chosen host (`prompt-domain` + `configFields`)**:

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

**OAuth2 (user's own OAuth app; proxy injects bearer token and refreshes automatically)**:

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

Optional manifest fields:

- `"extraAuthParams"` on an `oauth` secret (e.g. `{ "access_type": "offline" }`).
- `"setupNote"` for manual steps outside Tetherbox.
- `"connectionCheck"` (declare when possible):
  - `http-secret` (GET through proxy; passes on 2xx; `fixed` or `oauth` secret only, not `prompt-domain`): `{ "kind": "http-secret", "url": "https://api.example.com/v1/me", "secretKey": "EXAMPLE_API_KEY" }`
  - `http` (unauthenticated GET to `urlField` + optional `path`; passes on status < 500): `{ "kind": "http", "urlField": "serverUrl", "path": "/health" }`
  - `command` (runs as agent user; passes on exit 0; supports `{{key}}` config placeholders): `{ "kind": "command", "command": ["ssh", "--", "{{target}}", "true"] }`

## Finish setup

1. Run `validate_bot` and fix any schema, import, or secret-mismatch issues.
2. Call `request_setup` with `ref: { kind: "module", id: "<name>" }` and a one-sentence `reason`.
3. After the user confirms setup, run `check_secret` (expect `proxy` or `oauth`) and test a read-only HTTPS endpoint with `fetch_with_secret`. If the binding or pinned host is wrong, call `request_setup` again.
4. Check status codes, pagination, and response shapes (the proxy does not follow redirects; inspect `location`), and fix the module if responses differ.
