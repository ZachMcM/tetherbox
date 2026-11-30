---
name: jira
description: Work with Jira issues and Confluence pages through Atlassian's hosted Rovo MCP server.
---

# Jira

Jira's tools come from the `jira` MCP server in `mcp/jira.json`. They cover Jira issues and Confluence pages. In codemode, list them with `describeNamespace("mcp__jira")` or find one with `searchTools()`, and call them as `mcp__jira__<tool>`.

## Auth

The daemon holds this profile's Jira sign-in and adds it to each request, so the token never reaches you.

- If the server's tools are missing, fail with 401, or the server needs a sign-in, call `request_auth` with kind `mcp` and server `jira`, then end your turn.
- Never ask for an API key or token in chat.
