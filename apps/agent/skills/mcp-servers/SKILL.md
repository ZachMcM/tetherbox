---
name: mcp-servers
description: Connect a remote MCP server with an `mcp/<name>.json` file in the integrations directory.
---

# Remote MCP servers

Call `list_integrations` first and use `install_starter` when a starter covers the service. Remote streamable HTTP MCP servers only (no stdio, SSE-only, or local server processes).

## Add a server

1. Write `mcp/<name>.json` in the integrations directory (`<name>` is a lowercase slug):

   ```json
   {
     "url": "https://mcp.linear.app/mcp",
     "description": "Issues, projects, and comments in Linear",
     "exposure": "codemode"
   }
   ```

   - `url`: https streamable HTTP endpoint, usually ending in `/mcp`.
   - `description`: one sentence; shown in the system prompt and used to rank tools in `searchTools()`.
   - `exposure`: `codemode` (default), `deferred`, `direct`, or `hidden`. Keep `codemode` unless asked otherwise.
   - `toolExposure`: optional per-tool or `*` overrides, e.g. `{ "delete_*": "hidden" }`.
   - `auth`: omit or `{ "kind": "oauth" }` when the server supports dynamic registration (check `/.well-known/oauth-authorization-server` for `registration_endpoint`). Use `{ "kind": "oauth-client" }` for a user-registered OAuth app, or `{ "kind": "api-key" }` for a bearer token.
   - Both OAuth kinds accept optional `scopes` (set the smallest list needed; omitting asks for every scope in `/.well-known/oauth-protected-resource`) and `authorizationParams` (e.g. `{ "access_type": "offline", "prompt": "consent" }` for Google refresh tokens).

2. Run `validate_bot` and fix any issues. Call `request_setup` with `ref: { kind: "mcp", name: "<name>" }` and a one-sentence `reason`.
3. After the user confirms setup, test a read-only MCP tool. Tools load on the next turn as `mcp__<name>__<tool>`. In codemode, use `searchTools()` or `describeNamespace("mcp__<name>")`.

## When calls fail

- For a 401 or missing sign-in, call `request_setup` again.
- If the server rejects client registration, switch `auth` to `oauth-client`, validate, and call `request_setup` again.

Use `set_integration_enabled` to toggle the server in this bot, or `remove_integration` with `ref: { kind: "mcp", name: "<name>" }` and a one-sentence `reason` to remove it from the VM.
