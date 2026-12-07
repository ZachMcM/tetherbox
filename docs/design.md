# Design

Each section below names a constraint Tetherbox holds to, why it holds, and what it costs you. See [Architecture](architecture.md) for how the pieces fit together.

## The core fits in 1 GB of RAM

Tetherbox runs on the cheapest VPS tier. The daemon, a couple of agent runs, and short CLI calls fit in 1 GB. A headless browser, a language server, or a coding agent building a repo do not. You can run Tetherbox on a bigger VM, but the core doesn't need one.

So the VM coordinates and other machines do the heavy work. Integrations are thin clients that call remote APIs and exit. The agent's system prompt tells it to keep the VM lean and to ask before installing heavy packages, local runtimes, or background daemons.

You give up local browser automation and coding on the VM itself.

## Coding happens off the VM

Coding agents need a checkout, a toolchain, and room to build. Your workstation or a cloud sandbox already has those. Tetherbox dispatches the work through starters for Rex, Orca, Cursor, and OpenCode, then registers a poll job to pick the result back up when it finishes.

This keeps the VM small and keeps code where you can review it. It means coding tasks need your workstation online or a cloud runner configured.

## The agent never holds a stored secret

An agent reads web pages, emails, and API responses that it did not write. Any of them can contain instructions. If the agent process held your API keys, a prompt injection could send them anywhere.

The daemon keeps every API key and OAuth token you store in Tetherbox. It adds one to an outgoing request only when an enabled integration declares that key and the request goes to one of the secret's pinned domains or a subdomain of one. A compromised turn can misuse an API you connected, against the host it belongs to. It cannot read the stored key or send it to another host.

The proxy controls where stored keys go, not where data goes. Turns can run shell commands with open network access, so a prompt-injected turn can send out anything it has read.

The cost is that every integration declares its secrets and domains up front, and an SDK that insists on reading a key from the environment cannot be used directly. CLI logins are the exception. A CLI wrapped as a skill keeps its login in the agent user's `HOME`, so a prompt-injected turn can read that login and send it anywhere.

## One process per turn

The daemon spawns a fresh process as `tetherbox-agent` for each turn. That user cannot read the daemon's data directory. The process gets a run token that the daemon revokes when the turn ends, and nothing else.

A crash or a runaway turn takes down one run, not the service. Memory use drops back to the daemon's baseline between turns. Integration changes made during a turn load cleanly in the next one. The cost is process startup on every turn.

## Remote MCP servers only

A stdio MCP server is a process that stays running on the VM for every session that uses it. Several of them would exhaust 1 GB. Remote HTTP MCP servers cost nothing on the VM, and the vendor keeps them current.

Remote MCP servers default to `"exposure": "deferred"`, so their tools load on demand through `tool_search` instead of filling the model's tool list up front.

When a service offers only a local MCP server, the agent writes a module against its HTTP API or wraps its CLI.

## A CLI skill before an SDK

When a tool has a clean headless CLI, a Markdown skill that explains its flags is the whole integration. There is no dependency to install or update, and the CLI's own `--help` stays the source of truth. Modules exist for HTTP APIs, especially when a credential must stay behind the proxy.

## Everything the agent changes is a file in git

Memory, cron jobs, webhooks, artifacts, skills, modules, and MCP server configs are all plain files. Each bot directory is a git repo, and so is the integrations directory. The daemon commits the integrations directory after every turn.

You can read exactly what the agent knows and what it can do, see when it changed, and revert one change with `git revert`. The agent uses the same history to answer "when did this change?" without keeping dated notes in memory.

The cost is that there is no structured database of facts to query. The agent finds memory by reading file descriptions and grepping.

## Bots separate contexts

A bot has its own memory, jobs, webhooks, sessions, and set of enabled integrations. Integrations themselves are shared across the VM, so a skill written with one bot can be enabled for another without copying it.

A turn loads only its own bot's memory into the prompt by default and starts with only that bot's enabled integrations and declared secret keys. That keeps contexts separate in normal use, not as an OS-level or security boundary. Every turn runs as `tetherbox-agent` with access to all bot and session directories on disk. Through the internal API, a turn can also enable or disable installed integrations for itself or another bot, and list, read, create, or message any bot's sessions. A prompt-injected turn can read other bots' files, change other bots' integrations, or enable another installed integration for itself and make proxied requests using its credentials. The security boundary is the daemon's secret proxy, which keeps stored secret values out of agent runs and injects a secret only for a declared key and only to that secret's pinned domains or their subdomains.

## Private by default

The app listens on localhost and reaches your devices only through Tailscale Serve, so it is not on the public internet. Webhooks need a public URL, so you turn on Funnel for the webhook server explicitly. Each webhook must verify an HMAC signature unless you deliberately mark it public.

## A small core

The daemon handles sessions and live streaming, the secret proxy, OAuth, webhooks, messaging channels, cron, reminders, and the poller. Services, coding harnesses, and one-way notifiers such as `ntfy` are integrations, either starters you install or files the agent writes.

Tetherbox ships fewer integrations than other self-hosted agents. In return, the code that holds your credentials stays small enough to read.
