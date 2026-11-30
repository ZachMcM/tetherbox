---
name: sentry
description: Investigate Sentry issues, events, and traces through Sentry's hosted MCP server.
---

# Sentry

Sentry's tools come from the `sentry` MCP server in `mcp/sentry.json`. They cover issues, events, traces, and releases. In codemode, list them with `describeNamespace("mcp__sentry")` or find one with `searchTools()`, and call them as `mcp__sentry__<tool>`.

## Auth

The daemon holds this profile's Sentry sign-in and adds it to each request, so the token never reaches you.

- If the server's tools are missing, fail with 401, or the server needs a sign-in, call `request_auth` with kind `mcp` and server `sentry`, then end your turn.
- Never ask for an API key or token in chat.
