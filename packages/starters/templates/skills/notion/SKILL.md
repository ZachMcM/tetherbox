---
name: notion
description: Search and edit Notion pages and databases through Notion's hosted MCP server.
---

# Notion

Notion's tools come from the `notion` MCP server in `mcp/notion.json`. They cover pages, databases, and comments. In codemode, list them with `describeNamespace("mcp__notion")` or find one with `searchTools()`, and call them as `mcp__notion__<tool>`.

## Auth

The daemon holds this profile's Notion sign-in and adds it to each request, so the token never reaches you.

- If the server's tools are missing, fail with 401, or the server needs a sign-in, call `request_auth` with kind `mcp` and server `notion`, then end your turn.
- Never ask for an API key or token in chat.
