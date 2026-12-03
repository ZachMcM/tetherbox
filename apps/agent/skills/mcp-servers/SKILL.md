---
name: mcp-servers
description: Connect a remote MCP server with an `mcp/<name>.json` file in the integrations directory.
---

# Remote MCP servers

Call `list_integrations` first. Use `install_starter` when a starter covers the service. Otherwise, use the vendor's hosted MCP server. The daemon manages sign-in based on the server file's `auth` field.

Tetherbox runs on a 1 GB RAM VPS and supports remote (HTTP) MCP servers only. Do not add stdio servers, servers that only speak SSE, or local MCP server processes on the VM. If a service only offers a local MCP server or would require running a persistent daemon, heavy runtime, or more than 1 GB RAM on the VM, stop, explain the resource impact to the user, and confirm before taking another approach (such as calling a remote HTTP API or running it on the user's workstation).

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
   - `auth` says how the server authenticates. Omit it or use `{ "kind": "oauth" }` when the server supports dynamic registration. Check `/.well-known/oauth-authorization-server` for a `registration_endpoint`. Use `{ "kind": "oauth-client" }` for a user-registered OAuth app, or `{ "kind": "api-key" }` for a bearer token. The setup card collects credentials.
   - Both OAuth kinds take optional `scopes` and `authorizationParams`. Without `scopes`, the sign-in asks for every scope the server's `/.well-known/oauth-protected-resource` lists, so set them to the smallest list that covers what the user wants. `authorizationParams` adds query parameters to the sign-in URL, for example `{ "access_type": "offline", "prompt": "consent" }` so Google issues a refresh token.

2. Run `validate_profile` and fix any reported issues. Call `request_setup` with `ref: { kind: "mcp", name: "<name>" }` and a one-sentence `reason`. End your turn.
3. When the user confirms setup, test a read-only MCP tool. The tools load on the next turn as `mcp__<name>__<tool>`. In codemode, use `searchTools()` or `describeNamespace("mcp__<name>")`.

## When calls fail

- For a 401 or missing sign-in, call `request_setup` again.
- If the server rejects client registration, change `auth` to `oauth-client`, validate, and call `request_setup` again.

Use `set_integration_enabled` to change whether this profile loads the server. To remove it from the VM, call `remove_integration` with `ref: { kind: "mcp", name: "<name>" }` and a one-sentence `reason`, then end your turn.
