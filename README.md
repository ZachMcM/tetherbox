<p><img src="apps/web/public/logo.svg" alt="" width="96" height="96" /></p>

# tetherbox

An open-source, always-on agent for engineers, on a Linux VM you own. It watches GitHub, CI, and your tickets, hands coding work to the agents you already use, and texts you when something needs you. Bring your own model. API keys and OAuth tokens you store in Tetherbox stay in a separate daemon that the agent can't read.

- **Bots** separate work, side project, and personal contexts, each with its own memory, enabled integrations, and jobs.
- **Cron jobs, webhooks, reminders, and poll jobs** start turns on their own while you're away.
- **Telegram and iMessage channels** let you text a bot from your phone and get its replies there. iMessage and SMS go through Sendblue.
- **Skills, TypeScript modules, and remote MCP servers** are plain files on the VM. The agent can write new ones when you ask.
- **Coding work** runs off the VM, dispatched to tools like Cursor, OpenCode, Orca, or Rex on your workstation or in the cloud.

The core is small enough for a 1 GB RAM VPS. Move to a bigger VM when you add heavier tools.

## How it works

Each turn runs as its own unprivileged process on the VM. The daemon holds every API key and OAuth token you store in Tetherbox and adds one to an outgoing request only for the hosts it's pinned to. Memory, skills, modules, cron jobs, and webhooks are plain files in git, so you can read and revert anything the agent changes. See [Architecture](docs/architecture.md) and [Design](docs/design.md).

The proxy limits where stored keys go, not what the agent does with what it reads. Turns have a shell and open network access, so a prompt-injected turn can misuse an API you connected or send out data it has read. CLI logins sit in the agent user's home directory, where any turn can read them. See [SECURITY.md](SECURITY.md) for the full list of limits.

## How it compares

OpenClaw and Hermes Agent are also open source and self-hosted. They do more out of the box. Both connect to more messaging apps, such as WhatsApp, Discord, Slack, and Signal, and both have large skill catalogs. Both keep API keys in files under the user's home directory and run agent tools on the same host by default, so a shell command the agent runs can read those keys unless you set up sandboxing. Grok Bot is hosted by xAI, and its bots share a cloud computer that xAI runs.

Tetherbox keeps a smaller core, sends coding work to your workstation instead of running it on the VM, and keeps the API keys and OAuth tokens you store out of the agent's reach.

## Install on a VM

You need Node.js 22.12 or later and OpenSSH on your workstation, a Tailscale account, and a Linux VM with at least 1 GB RAM that you can reach by SSH with sudo access. 1 GB covers the core. Size up if you plan to install heavier CLIs or run many turns at once. Connect your workstation to the tailnet where you plan to run Tetherbox.

```sh
curl -fsSL https://raw.githubusercontent.com/ZachMcM/tetherbox/main/install.sh | sh
```

The script installs the `tetherbox` CLI into `~/.local/bin` and starts the VM setup wizard. Pass an [SSH alias](https://github.com/ZachMcM/tetherbox/blob/main/docs/ssh.md) directly with `sh -s -- homebox`, or set `TETHERBOX_NO_SETUP=1` to install only the CLI. The wizard checks the VM, shows what it plans to install or update, and asks before applying changes. Follow any SSH, sudo, or [Tailscale sign-in](https://github.com/ZachMcM/tetherbox/blob/main/docs/tailscale.md) prompts. Open the HTTPS URL the wizard prints and sign in with the app token. In the app, connect a model provider, create a bot, and start a session.

Use `install --yes <alias>` to skip the plan confirmation. SSH and sudo prompts, and any Tailscale sign-in, still apply.

The native installer targets x86-64 and ARM64 VMs with glibc and systemd. Debian and Ubuntu setup installs `ca-certificates`, `curl`, and `git` automatically. On other eligible distros, provide `curl`, `git`, and Tailscale before setup. Setup downloads the pinned Node 24 release and VM runtime tarball from GitHub Releases and verifies their SHA-256 checksums.

The app uses private Tailscale Serve on HTTPS port 443. To receive webhooks from the public internet, run `tetherbox funnel on`, or pass `--funnel` to the installer. It sets up Funnel on port 8443 for the webhook server, subject to your tailnet policy. Run `tetherbox funnel off` to turn it off. Both commands use the saved VM unless you pass an SSH alias.

If setup is interrupted, rerun `tetherbox install`. The installer remembers the last successfully configured SSH alias. The app token, SQLite database, credentials, bots, integrations, sessions, and CLI logins stay on the VM. Credential files are readable by the daemon account and stored in plaintext at rest.

See [Troubleshoot VM setup](https://github.com/ZachMcM/tetherbox/blob/main/docs/troubleshooting.md) for failed installs, daemon logs, and app token recovery.

## Use Tetherbox

Make a bot for each area you want kept apart. Do a task once in chat, then ask the agent to save it as a skill or run it on a schedule. Coding work goes to your workstation, not the VM. Over time the agent writes its own integrations and keeps its memory tidy. See [Using Tetherbox](docs/usage.md) and [How Tetherbox improves itself](docs/self-improvement.md).

## Update Tetherbox

Run:

```sh
tetherbox update
```

Use `tetherbox update --prerelease` to include release candidates, or `tetherbox update --version <version>` (or `TETHERBOX_VERSION=<version>` with `install.sh`) to install a specific release or release candidate.

The command updates the workstation CLI from GitHub Releases and applies the matching daemon, agent, web app, and dependencies on the saved VM. It uses the existing SSH alias and Tailscale configuration. If the new service fails its health check, the VM attempts to restore the last healthy release. The CLI stays updated, and you can rerun the same command after fixing the error.

## Telemetry

The daemon sends anonymous usage events to PostHog (`https://us.i.posthog.com/capture/`) by default. Local development via `pnpm dev` sets `TETHERBOX_TELEMETRY=0` by default.

On first send, the daemon generates two random UUIDs and stores them in SQLite (`app_settings`). One (`telemetry_install_id`) is sent as `distinct_id` on every event. The other (`telemetry_bot_salt`) stays on the VM and salts a SHA-256 hash of each bot ID. Every event also sets `$ip: null` and `$process_person_profile: false`. Events do not include prompts, messages, transcripts, memory, secrets, bot names, custom integration names, usernames, hostnames, or VM identifiers.

The daemon sends two events:

- **`instance_heartbeat`** runs on daemon startup and every 24 hours. Properties: `version`, `bot_count`, `installed_starters` (sorted built-in starter IDs), `custom_integration_count`, `cron_job_count`, `webhook_count`, `poll_job_count`, and `reminder_count`.
- **`turn_completed`** runs after each started turn finishes. Properties: `bot_hash` (first 16 hex characters of `SHA-256("<salt>:<botId>")`), `provider`, `model_id`, `trigger_kind` (`user`, `cron`, `webhook`, `poll`, `reminder`, or `agent`), `status` (`completed`, `failed`, `aborted`, or `timed_out`), `enabled_starters` (sorted built-in starter IDs enabled for that turn), and `custom_enabled_count`.

To turn telemetry off:

- In the web app, turn off **Anonymous usage data** under **Settings > General > Privacy**.
- Set `TETHERBOX_TELEMETRY=false` (or `0`) in the daemon environment.
- Set `DO_NOT_TRACK` to any non-empty value other than `0` or `false` (case-insensitive, for example `DO_NOT_TRACK=1`).

Environment variables override the Settings toggle. On a VM running systemd, `tetherbox update` overwrites `/etc/systemd/system/tetherbox.service`, so set environment variables in a drop-in override:

```sh
sudo systemctl edit tetherbox.service
```

Add:

```ini
[Service]
Environment=TETHERBOX_TELEMETRY=false
```

Then restart the service:

```sh
sudo systemctl restart tetherbox.service
```

## Docs

- [Using Tetherbox](docs/usage.md): bots, skills, background jobs, channels, and coding handoff.
- [How Tetherbox improves itself](docs/self-improvement.md): memory, upkeep, and integrations the agent writes.
- [Architecture](docs/architecture.md): processes, the life of a turn, where state lives, and the trust model.
- [Design](docs/design.md): the constraints Tetherbox holds to and what they cost.
- [Connect to your VM over SSH](docs/ssh.md)
- [Connect Tetherbox to your tailnet](docs/tailscale.md)
- [Connect Google Workspace](docs/google-workspace.md): Gmail, Google Calendar, and Google Drive MCP setup and troubleshooting.
- [Troubleshoot VM setup](docs/troubleshooting.md)
- [Security policy](SECURITY.md): how to report a vulnerability, the threat model, and known limits.

## Development

Requires Node 24 and pnpm.

```sh
pnpm install
pnpm typecheck
pnpm build
```

### Running locally

Run the daemon in Docker to test the VM's Linux user permissions locally. The daemon runs as `tetherbox` and starts agent processes as `tetherbox-agent`. CLI installs go into the agent user's home. The container mounts runtime source and skill files read-only. Editing daemon source on the host restarts the daemon.

```sh
pnpm dev           # start the daemon container and Vite together
pnpm dev:token     # in another terminal, print the app token for the login screen
```

Open http://localhost:5173. Vite proxies API requests to the daemon on port 8788. Public routes use port 8787. To run the services separately, use `pnpm dev:daemon` and `pnpm dev:web`.

Set `TETHERBOX_DEV_APP_PORT` or `TETHERBOX_DEV_PUBLIC_PORT` to publish the container on other host ports (`pnpm dev` forwards `TETHERBOX_DEV_APP_PORT` to Vite automatically; set `VITE_API_TARGET` when running `pnpm dev:web` separately). Daemon state, bots, and the agent user's home live in Docker volumes. Running `docker compose -f docker/dev/compose.yaml down -v` resets them.

After changing dependencies or source in `core` or `starters`, restart `pnpm dev` to rebuild the daemon image.

### Marketing site

`apps/marketing` is the Next.js marketing site. Run `pnpm dev:marketing` and open http://localhost:3100.

To deploy it on Vercel, import the repository and set the project's root directory to `apps/marketing`. Enable Web Analytics and Speed Insights in the project settings. The site reports `install_command_copied` and `outbound_click` custom events.
