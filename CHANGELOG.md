# Changelog

## v0.1.0

First release. Tetherbox runs a personal agent on a Linux VM with at least 1 GB of RAM. Each turn runs in a Pi SDK session, and the daemon keeps your API keys and tokens out of the agent's reach.

### Bots and sessions

- Bots keep work, personal, and project contexts apart. Each has its own `MEMORY.md`, memory directory, sessions, jobs, and enabled integrations, tracked in git.
- The agent can create bots, read and message sessions in other bots, and hand off work with a notification when it finishes.
- Pick a model and effort level per session. Connect a provider with an API key or an OAuth login: Anthropic, OpenAI, OpenAI Codex, Google, OpenRouter, OpenCode, xAI, or GitHub Copilot.
- Chat with file and image uploads, dictation, a Markdown editor, branched undo and edit, and search across conversation messages.
- The agent can ask structured questions mid-turn, render tables, charts, and status cards inline, and open artifacts, images, Markdown, and PDFs in a side panel.
- Built-in tools include web search through the model provider, web fetch, and reading PDFs and images.
- The agent can save a procedure as a skill and keep its memory index and upkeep current.

### Background jobs

- Cron jobs, webhooks, reminders, and poll jobs start turns without you.
- Reminders reopen their original session when they fire.
- Concurrent turns are capped, three by default and configurable in settings, and a cron job does not start while its previous run is still going.

### Channels

- Text a bot through Telegram, by long polling or by webhook when Funnel is on.
- Text a bot through Sendblue for iMessage and SMS. Tetherbox registers the webhook.
- Only senders you approve or allow can start turns. Each sender gets one conversation per channel, and `/new` starts a fresh one.

### Integrations and MCP

- Integrations are skills, TypeScript modules, and remote MCP servers stored as plain files on the VM. The agent can write new ones and validate them before enabling.
- Starters for `gh`, `ntfy`, Rex, Orca, Cursor, and OpenCode. The coding starters hand coding work to your workstation or the cloud and register a poll job for the result.
- Remote MCP servers with OAuth sign-in per server, and MCP form elicitation for approving tool calls, used by the Google Workspace setup.
- CLIs that integrations need install on the VM when you enable them.
- Connection checks, including an `http-secret` check that verifies a credential through the secret proxy.
- Run errors explain missing secrets and modules that fail to load.

### Install and update

- `install.sh` installs the `tetherbox` CLI, and `tetherbox install` sets up the VM over SSH: system users, a systemd service, and Tailscale Serve for the web app.
- The CLI and VM runtime ship as GitHub Releases tarballs. Setup verifies their SHA-256 checksums and installs a pinned Node 24.
- `tetherbox update` updates the CLI and the VM, and restores the last healthy release if the new one fails its health check. `--prerelease` and `--version` select other releases.
- `tetherbox funnel on|off` turns the public webhook endpoint on or off through Tailscale Funnel.

### Security model

- The daemon is the only process that reads stored secrets, OAuth tokens, and model credentials. Agent runs use them only through the secret proxy and the LLM proxy.
- The secret proxy injects a secret only for a key an enabled integration declares, and only to that secret's pinned domains or their subdomains, over https without following redirects.
- Each secret belongs to the integration or webhook that declares it.
- The public webhook server limits request sizes and prompt payloads. The daemon reads files in agent-writable directories defensively, and bot and integration git repos are owned by the agent user.
- Known limits are listed in [SECURITY.md](SECURITY.md).

### Telemetry

- The daemon sends two anonymous PostHog events, `instance_heartbeat` and `turn_completed`, with no prompts, messages, secrets, names, or host identifiers. Bot IDs are salted and hashed.
- Turn it off under **Settings > General > Privacy**, or with `TETHERBOX_TELEMETRY=false` or `DO_NOT_TRACK=1`.
