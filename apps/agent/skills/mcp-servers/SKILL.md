---
name: mcp-servers
description: Connect a remote MCP server with an `mcp/<name>.json` file in the integrations directory.
---

# Remote MCP servers

Use a vendor's hosted MCP server when no starter covers the service. The daemon manages sign-in based on the server file's `auth` field.

Tetherbox supports remote (HTTP) servers only. Do not add stdio servers or servers that only speak SSE.

## Add a server

1. Write `mcp/<name>.json` in the integrations directory, where `<name>` is a lowercase slug:

   ```json
   {
     "url": "https://mcp.linear.app/mcp",
     "description": "Issues, projects, and comments in Linear",
     "exposure": "codemode"
   }
   ```

   - `url` must be the server's https streamable HTTP endpoint, usually ending in `/mcp`.
   - `description` is one sentence. It lists the server in the system prompt and ranks its tools in `searchTools()`.
   - `exposure` is `codemode` (the default), `deferred`, `direct`, or `hidden`. Keep `codemode` unless the user asks otherwise.
   - `toolExposure` optionally overrides single tools by name or `*` pattern, for example `{ "delete_*": "hidden" }`.
   - `auth` says how the server authenticates. Leave it out (or use `{ "kind": "oauth" }`) when the server lets clients register themselves; check its `/.well-known/oauth-authorization-server` for a `registration_endpoint`. Use `{ "kind": "oauth-client" }` when it only accepts an OAuth app the user registers with the vendor, such as Slack; the integration page collects the app's client ID and secret. Use `{ "kind": "api-key" }` when it takes a token as a bearer header; the integration page collects the key.
   - Both OAuth kinds take optional `scopes` and `authorizationParams`. Without `scopes`, the sign-in asks for every scope the server's `/.well-known/oauth-protected-resource` lists, so set them to the smallest list that covers what the user wants. `authorizationParams` adds query parameters to the sign-in URL, for example `{ "access_type": "offline", "prompt": "consent" }` so Google issues a refresh token.

2. Run `validate_profile` and fix any reported issues. Call `show_setup_link` with `target: { kind: "integration", ref: { kind: "mcp", name: "<name>" } }` and a one-sentence `reason`. End your turn.
3. When the user confirms setup, test a read-only MCP tool. The tools load on the next turn as `mcp__<name>__<tool>`. In codemode, use `searchTools()` or `describeNamespace("mcp__<name>")`. If the workflow also calls an API with a proxy-backed secret, verify it with `check_secret` and `fetch_with_secret`.

## When calls fail

- For a 401 or missing sign-in, show the setup link again.
- If the server rejects client registration, change `auth` to `oauth-client`, validate, and show the setup link again.

The user can disconnect or remove the server from its integration page.
