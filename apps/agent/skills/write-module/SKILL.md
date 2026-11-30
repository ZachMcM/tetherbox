---
name: write-module
description: Write a TypeScript module for a service's HTTP API, including reverse-engineering an undocumented one.
---

# Writing a TypeScript module

Write a module at `modules/<name>/index.ts` when a service has no starter, no hosted MCP server (`mcp-servers` skill), and no clean CLI (`wrap-cli` skill), or when you need typed tools over its HTTP API. Its credentials stay behind the daemon's domain-pinned secret proxy.

## When the API is undocumented

Probe the API through the secret proxy before writing the module, then encode the endpoints, parameters, and response shapes you verified.

### Set up the secret safely

Never ask the user to paste an API key, bearer token, session cookie, or password in chat, and never put credentials into `curl` commands or files.

1. Identify the API hostname and auth scheme (Bearer token, custom header, or query parameter) from documentation, OpenAPI specs, or unauthenticated `401`/`403` error responses.
2. Call `check_secret` for the secret key you plan to use and confirm it is set with binding kind `proxy`.
3. If it is missing or has the wrong binding kind, call `request_auth` with kind `value`, the exact key name, a `proxy` binding pinned to the API hostnames, and the injection mode (`bearer`, a `header` such as `X-Api-Key` or `Cookie`, or a `query` parameter such as `api_key`). End your turn and continue when the user confirms.
4. Pin only the narrowest hostname required (for example `api.example.com`, not `example.com`).

### Probe through the secret proxy

Use the built-in `fetch_with_secret` tool to send authenticated HTTPS requests through the daemon's secret proxy without ever seeing the raw credential:

- Start with safe read-only `GET` endpoints (such as `/me`, `/viewer`, or a list endpoint with a small `limit`) before testing mutations.
- If the proxy returns `403` saying the secret is not pinned to that host or is not bound for proxy use, call `request_auth` again with the exact required hostname and injection mode.
- Inspect status codes, pagination cursors, rate-limit headers, and error payload shapes.
- Remember the proxy does not follow redirects automatically (`redirect: "manual"`), so check `3xx` `location` headers if an endpoint redirects to another host.
- Never copy response fields that contain tokens or session cookies into memory or files.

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
            text: `Missing ${SECRET_KEY}. Call request_auth to ask the user for it, pinned to api.example.com.`,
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

1. Call `check_secret` with the secret key before relying on it.
2. Confirm both that the secret exists and that its binding kind is `proxy` or `oauth` (not `daemon` or `llm`).
3. If it is missing or has the wrong binding kind, never ask for the value in chat. Call `request_auth` and end your turn:
   - API keys or tokens: kind `value` with the exact key name and a `proxy` binding giving the pinned API hostname (`api.host`) and injection mode (`bearer`, `header` `<Header-Name>`, or `query` `<param>`).
   - Built-in OAuth2 preset (`gcal`, `gdrive`, `gmail`): kind `oauth` with the preset id.
   - Custom OAuth2 provider: `request_auth` cannot set these up. Tell the user to add it in Tetherbox Settings -> Integrations -> Add custom, with the exact secret key, auth/token URLs, pinned API hostname, and scopes.
4. Pin the narrowest API hostname needed (for example `api.linear.app`, not `linear.app`).
5. Inside tool handlers, call `ctx.fetchWithSecret(key, "https://<api.host>/...", init)` with an `https://` URL. Do not pass the secret manually in headers or query strings.

## Manifest

Write `modules/<name>/integration.json` next to `index.ts`. It describes what the module needs, so settings can show its setup. Do not include `id` or `kind`; the directory path sets both.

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
- Use `"oauthPreset": "gcal" | "gdrive" | "gmail"` instead of a secret for a built-in OAuth preset.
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

- Add `"setupNote"` for any manual step the user must do outside Tetherbox.

## Validate before finishing

1. Verify the module parses cleanly under Node (for example `node --input-type=module -e 'import("./modules/<name>/index.ts")'`).
2. Run `validate_profile` and fix any reported issues, including ones in `integration.json`.
3. Commit the module and its manifest in the profile repository.
