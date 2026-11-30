---
name: linear
description: Work with Linear issues, projects, and comments through Linear's hosted MCP server.
---

# Linear

Linear's tools come from the `linear` MCP server in `mcp/linear.json`. They cover issues, projects, cycles, and comments. In codemode, list them with `describeNamespace("mcp__linear")` or find one with `searchTools()`, and call them as `mcp__linear__<tool>`.

## Auth

The daemon holds this profile's Linear sign-in and adds it to each request, so the token never reaches you.

- If the server's tools are missing, fail with 401, or the server needs a sign-in, call `request_auth` with kind `mcp` and server `linear`, then end your turn.
- Never ask for an API key or token in chat.
