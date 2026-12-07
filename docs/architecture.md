# Architecture

Tetherbox runs on one Linux VM. An always-on daemon owns credentials and state, and each agent turn runs in its own short-lived process as an unprivileged user.

```
browser ──── Tailscale Serve :443 ───▶ app server ────┐
internet ─── Funnel :8443 (optional) ─▶ public server ┤
                                                      ▼
                                                 ┌────────┐ ──── spawns ────▶ ┌───────────┐
              model providers, ◀── proxies ───── │ daemon │                   │ agent run │
              service APIs                       └────────┘ ◀─ unix socket ── └───────────┘
                                                                                    │
                                                         bot dir, integrations dir

tetherbox CLI ── ssh ──▶ VM (install and update)
```

## Processes

| Process         | Runs as           | Lifetime    | Does                                                                                       |
| --------------- | ----------------- | ----------- | ------------------------------------------------------------------------------------------ |
| Daemon          | `tetherbox`       | Always on   | Stores secrets and sessions, serves the web app and webhooks, schedules jobs, spawns runs. |
| Agent run       | `tetherbox-agent` | One turn    | Builds a Pi session, loads the bot's integrations, and runs the model.                     |
| Web app         | Your browser      | While open  | Chat, settings, and credentials UI. The daemon serves it over private Tailscale Serve.     |
| `tetherbox` CLI | You               | One command | Installs and updates the VM over your SSH alias.                                           |

The daemon listens on three sockets:

- The **app server** (localhost:8788, exposed through Tailscale Serve on 443) serves the web app and `/api/*`, which requires the app token.
- The **public server** (localhost:8787, exposed through Funnel on 8443 only after `tetherbox funnel on` or `install --funnel`) receives webhooks, channel webhooks, and OAuth callbacks. Treat every route on it as internet-facing. While Funnel is on, the installer writes its URL to `/var/lib/tetherbox/public-url` so the daemon can register channel webhooks.
- The **internal Unix socket** (`/run/tetherbox/internal.sock`) is the only way an agent run talks to the daemon.

## A turn, start to finish

1. Something starts a turn: a chat message, a text from a channel, a cron job, a webhook delivery, a reminder, a poll job that finished or stalled, or a delegated run that finished.
2. The daemon issues a run token and spawns the agent entry point as `tetherbox-agent`. The child's environment holds only `PATH` and `LANG`. The turn input, including the run token, model choice, and enabled integrations, arrives as JSON on stdin.
3. The agent builds the session. It loads the built-in skills, the bot's enabled skills, modules, and remote MCP servers, then the bot's `MEMORY.md` and memory index into the system prompt.
4. The model runs tool calls directly, loading deferred remote MCP tools on demand through `tool_search`.
5. The agent streams newline-delimited `TurnStreamEvent` JSON on stdout. The daemon validates each line and forwards it to the web app live.
6. Every model request and every authenticated API call goes through the daemon over the internal socket, tagged with the run token.
7. When the run exits, the daemon revokes the run token, commits the integrations directory, and reloads the bot. New or changed cron jobs, webhooks, skills, and modules take effect for the next turn.

A turn that runs longer than `TETHERBOX_TURN_TIMEOUT_SECONDS` (900 by default) is stopped.

Turns started by cron, webhooks, reminders, and poll jobs run with a note in the prompt that nobody is watching. The agent makes reasonable choices, says what it assumed, and offers outward actions that need approval in its reply instead of taking them.

## Channels

A channel connects a messaging provider (Telegram or Sendblue) to one bot. The daemon owns the provider credentials and talks to the provider's REST API directly. Agent runs never see them.

1. A message arrives by webhook on the public server or, for Telegram without Funnel, by long polling. The daemon checks the provider's shared secret and drops senders who aren't on the channel's allowlist.
2. The daemon buffers each sender's messages for two seconds and holds them while that sender's turn is running, then starts one `channel` turn in the sender's inbox session. Photos and files are saved as attachments.
3. The turn's system prompt says the reply goes out as a text, and web-only tools such as `ask_questions` are left out.
4. When any turn in an inbox session finishes, the daemon texts its final reply back, unless the reply is exactly `NO_REPLY` or the turn came from the web app.

Inbox sessions are keyed by channel and sender. After the channel's idle window, the next message archives the old session and starts a new one.

## Where state lives

| Path                           | Owner       | Holds                                                                                               |
| ------------------------------ | ----------- | --------------------------------------------------------------------------------------------------- |
| `/var/lib/tetherbox`           | Daemon only | SQLite database (sessions, bots, channels, reminders, poll jobs, settings), credentials, app token. |
| `/srv/tetherbox/bots/<id>`     | Shared      | One git repo per bot: `MEMORY.md`, `memory/`, `cron/`, `webhooks/`, `artifacts/`.                   |
| `/srv/tetherbox/integrations`  | Shared      | One git repo for the VM: `skills/`, `modules/`, `mcp/`, and `config.json`.                          |
| `/srv/tetherbox/sessions/<id>` | Shared      | One bot's session transcripts as JSONL, one file per session.                                       |
| `tetherbox-agent`'s `HOME`     | Agent user  | Logins for CLIs wrapped as skills. Every run shares them.                                           |

Integrations live once per VM. Each bot chooses which of them to enable, and that choice is stored in SQLite.

## Trust model

The daemon is the only process that can read stored API keys, OAuth tokens, and model provider credentials. Agent runs never receive them through the environment, stdin, or files.

- **Service APIs.** A module or `fetch_with_secret` sends a request to `/proxy/<host>/<path>` with the name of a secret. The daemon adds the secret only if an integration currently enabled in the bot declares that key and `<host>` matches one of the secret's pinned domains or a subdomain of one. The proxy strips the secret-name and run-token headers before forwarding.
- **Model providers.** The agent sends model requests to the daemon's LLM proxy, which strips any auth headers and adds the real credential. For an OAuth login, the agent holds only a placeholder token shaped like the real one.
- **Remote MCP servers.** The daemon runs the OAuth flow and injects the token through the same proxy.
- **Integration code.** The daemon never imports or runs files from the integrations directory. Modules load only inside agent runs, under Node's type stripping, and get network access to credentials only through `ModuleContext`.
- **Bots.** A bot controls which memory loads into a turn's prompt by default and which integrations and declared secret keys the turn starts with. Bots are not an OS-level or security boundary. Every turn runs as `tetherbox-agent` with group access to all bot and session directories on disk. Through the internal API, a turn can enable or disable installed integrations for itself or another bot, and list, read, create, or message sessions in any bot. A prompt-injected turn can read other bots' files, change other bots' integrations, or enable another installed integration for itself and make proxied requests using its credentials. The security boundary is the daemon's secret proxy, which keeps stored secret values out of agent runs and injects a secret only for a declared key and only to that secret's pinned domains or their subdomains.
- **CLI logins** are the exception. A CLI wrapped as a skill reads its own login from the agent user's `HOME`, so any run can read it. Prefer a module or MCP server behind the proxy when a credential must stay hidden from the agent.
- **Network.** Agent runs can run shell commands and reach any host directly. The proxy controls where stored secrets go, not where the agent sends data it has read.

Credential files on disk are plaintext, readable by the daemon account only.

See [Design](design.md) for why Tetherbox is built this way.
