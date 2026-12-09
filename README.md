<p><img src="apps/web/public/logo.svg" alt="" width="96" height="96" /></p>

# tetherbox

**An always-on agent for engineers, on a Linux VM you own.**

Tetherbox watches GitHub, CI, and your tickets while you're away. It hands coding work to the agents you already use and texts you when something needs you. Bring your own model. The API keys and OAuth tokens you give it stay in a separate daemon that the agent can't read.

The core fits on a 1 GB RAM VPS. Free and open source under MIT.

```sh
curl -fsSL https://raw.githubusercontent.com/ZachMcM/tetherbox/main/install.sh | sh
```

## What it does

- **Bots keep contexts apart.** Work, a side project, and personal each get their own memory, integrations, and jobs. A turn loads one bot's context by default.
- **It works while you don't.** Cron jobs, webhooks, reminders, and poll jobs start turns on their own. Results land in a conversation you open later.
- **Text it from your phone.** Telegram and iMessage (through Sendblue) connect to a bot, and its replies come back there.
- **Coding runs where it should.** Tetherbox dispatches coding work to Cursor, OpenCode, Orca, or Rex on your workstation or in the cloud, not on the VM.
- **It extends itself.** Skills, TypeScript modules, and remote MCP servers are plain files on the VM. Ask the agent for a new integration and it writes one.
- **You can read everything it changes.** Memory, skills, modules, cron jobs, and webhooks live in git, so you can diff and revert any of it.

## Keys stay out of the agent's reach

Each turn runs as its own unprivileged process. The daemon holds every key you store and adds it to an outgoing request only for the hosts it's pinned to. The agent never sees the real value.

That limits where your keys go. It doesn't limit what a turn does with data it can read: turns have a shell and open network access, and CLI logins live in the agent user's home. [SECURITY.md](SECURITY.md) lists every known limit.

## How it compares

OpenClaw and Hermes Agent are also open source and self-hosted, and they do more out of the box: more messaging apps, bigger skill catalogs. Both keep API keys in files the agent's shell can read unless you set up sandboxing. Grok Bot is hosted by xAI on a shared cloud computer.

Tetherbox keeps a smaller core, sends coding work to your workstation, and keeps stored keys out of the agent's process.

## Get started

You need a Linux VM with 1 GB RAM, SSH with sudo, and a Tailscale account. The install script sets up the CLI and walks you through the VM. Open the URL it prints, connect a model provider, and create your first bot. [Install and update Tetherbox](docs/install.md) has the full requirements and options.

## Docs

- [Install and update](docs/install.md): requirements, the setup wizard, webhooks over Funnel, and updates.
- [Using Tetherbox](docs/usage.md): bots, skills, background jobs, channels, and coding handoff.
- [How Tetherbox improves itself](docs/self-improvement.md): memory, upkeep, and integrations the agent writes.
- [Architecture](docs/architecture.md): processes, the life of a turn, where state lives, and the trust model.
- [Design](docs/design.md): the constraints Tetherbox holds to and what they cost.
- [Connect to your VM over SSH](docs/ssh.md)
- [Connect Tetherbox to your tailnet](docs/tailscale.md)
- [Connect Google Workspace](docs/google-workspace.md)
- [Troubleshoot VM setup](docs/troubleshooting.md)
- [Telemetry](docs/telemetry.md): the anonymous usage events the daemon sends by default, and how to turn them off.
- [Development](docs/development.md): build, test, and run the daemon locally in Docker.
- [Security policy](SECURITY.md): reporting a vulnerability, the threat model, and known limits.
