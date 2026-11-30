---
name: mcp-servers
description: Connect a remote MCP server to this profile with an `mcp/<name>.json` file and an OAuth sign-in card.
---

# Remote MCP servers

Connect a vendor's hosted MCP server when no starter covers the service. Use `add_starter` for the MCP servers Tetherbox ships as starters; any other remote server works the same way through its own file. Prefer an MCP server over a CLI skill or a module: its tools reach you through codemode without adding to the prompt, and the daemon holds the OAuth token.

Tetherbox supports remote (HTTP) servers only. Do not add stdio servers or servers that only speak SSE.

## Add a server

1. Write `mcp/<name>.json`, where `<name>` is a lowercase slug:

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
   - `auth` says how the server authenticates. Leave it out (or use `{ "kind": "oauth" }`) when the server lets clients register themselves; check its `/.well-known/oauth-authorization-server` for a `registration_endpoint`. Use `{ "kind": "oauth-client" }` when it only accepts an OAuth app the user registers with the vendor, such as Slack; the sign-in card collects the app's client ID and secret. Use `{ "kind": "api-key" }` when it takes a token as a bearer header; the card collects the key.
   - Both OAuth kinds take optional `scopes` and `authorizationParams`. Without `scopes`, the sign-in asks for every scope the server's `/.well-known/oauth-protected-resource` lists, so set them to the smallest list that covers what the user wants. `authorizationParams` adds query parameters to the sign-in URL, for example `{ "access_type": "offline", "prompt": "consent" }` so Google issues a refresh token.

2. Call `validate_profile`.
3. Call `request_auth` with kind `mcp` and `server` set to `<name>`, then end your turn. The user signs in from the card, and the daemon stores the token for this profile.

The server's tools load at the start of the next turn as `mcp__<name>__<tool>`. In codemode, find them with `searchTools()` or `describeNamespace("mcp__<name>")`.

## When calls fail

- If a server's tools fail with 401 or the server shows as needing sign-in, call `request_auth` with kind `mcp` for it again.
- If sign-in fails because the server rejects client registration, switch `auth` to `oauth-client` and call `request_auth` again.

Remove a server by deleting `mcp/<name>.json`. The user can disconnect it or remove it from profile settings.
