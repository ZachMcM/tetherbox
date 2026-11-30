# Tetherbox

Tetherbox is a self-hosted personal assistant for engineers. It runs on a user's Linux VM and runs each turn in a Pi SDK session with Code Mode enabled.

## Layout

| Path                | What it is                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/daemon`       | Always-on service. Owns secrets, SQLite session state, the internal, app, and public Hono servers, cron, the background poller, and spawning agent runs. |
| `apps/agent`        | Pi SDK runner. The daemon spawns one process per turn as an unprivileged OS user. Ships the built-in tools and skills and the `agent-browser` wrapper.   |
| `apps/web`          | Vite + React SPA using TanStack Router, TanStack Query, `@tetherbox/ui`, and `@tetherbox/core/app`. Served by the daemon over Tailscale Serve.           |
| `apps/cli`          | `tetherbox` CLI that runs on the user's machine and drives the VM over an SSH alias.                                                                     |
| `packages/core`     | Shared zod schemas, branded ids, the TS module contract, and the typed internal and app RPC APIs and clients.                                            |
| `packages/ui`       | Shared shadcn/ui (`base-nova`) component library and Tailwind v4 theme tokens used by `apps/web`.                                                        |
| `packages/starters` | Opt-in skills and TS modules copied into a profile when enabled. They use the same format as agent-written ones.                                         |

## Process model and trust boundaries

- The daemon runs as the `tetherbox` OS user and is the only process that can read secrets, OAuth tokens, or provider credentials.
- Agent runs get their input as JSON on stdin and stream newline-delimited `TurnStreamEvent` JSON lines on stdout. Nothing secret goes through their environment.
- Agent runs reach the daemon only through the internal Unix socket, authenticated by a per-run token. `createInternalApi` in `packages/core` defines those routes, and the daemon supplies the handlers.
- Integration secrets and OAuth logins belong to a profile. The daemon stores them per profile under `<dataDir>/profile-credentials/<profileId>/` and resolves every lookup (the secret proxy, `check_secret`, module `hasSecret`, webhook verification) in the run's or webhook's profile, so one profile never sees another's credentials. Deleting a profile deletes its credentials, and `copy_integration` never copies them. A user can copy one credential from another profile with "Use the same account as…" (`/api/profiles/<id>/credentials/copy`).
- CLI logins also belong to a profile. Agent runs, CLI sign-ins, CLI auth checks, and poll checks get `HOME=~/.local/share/tetherbox/profiles/<profileId>/home` in the agent user's home, and `TETHERBOX_AGENT_HOME` keeps the real home. Binaries and `~/.ssh` stay shared: `PATH` keeps the real home's `~/.local/bin`, each profile `HOME` links `~/.ssh` to the real one, and CLI installs run with the real `HOME`. Deleting a profile deletes its `HOME`. A CLI login can be copied from another profile when the integration's `cli.auth` lists `configPaths`.
- LLM provider keys and logins and OAuth app client credentials (such as the Google client ID and secret) are VM-wide. A user registers an OAuth app once and connects an account in each profile.
- Secrets leave the daemon only through the secret proxy (`/proxy/<host>/...`), which injects a secret when the target host is one of its pinned domains. LLM calls go through `/llm/<provider>/...` the same way, using either an API key or an OAuth login that the daemon refreshes (configured in the web app). For OAuth, the agent gets only a placeholder token shaped like the real one.
- The app server listens on localhost (`TETHERBOX_APP_PORT`, default 8788), is exposed privately through Tailscale Serve, and requires the daemon's `app-token` (bearer header or `HttpOnly` cookie) on `/api/*` so unprivileged local users such as `tetherbox-agent` cannot call admin routes over loopback.
- The public server listens on localhost and is exposed through Tailscale Funnel. Treat every route on it as internet-facing.
- The daemon never imports or runs code from a profile. Profile modules load only inside agent runs.
- Each profile's browser runs as the agent user, which is the one place credentials live outside the daemon. Its cookies, and anything typed into its pages, are within reach of any agent run. Profiles share that OS user, so separate browser data dirs keep their logins apart by convention only.

## Profiles

A profile is a git-backed directory under the profiles root. Sessions are grouped under their profile, backed by Pi `.jsonl` files and indexed in SQLite. Files are the source of truth for profile config, and `profileLayout` in `packages/core` names them:

```
profile.json                     enabled integrations and their config
MEMORY.md                        memory index, loaded into every turn (capped at 8 KB)
memory/                          topic files; folders get an INDEX.md
skills/<name>/SKILL.md
skills/<name>/integration.json   skill metadata and any CLI setup or config
modules/<name>/index.ts
modules/<name>/integration.json  secrets, OAuth preset, and config the module needs
cron/<name>.json                 schedule and prompt
webhooks/<name>.json             prompt and verification, served at /hooks/<profileId>/<name>
mcp/<name>.json                  remote MCP server: URL, description, exposure, toolExposure
artifacts/<name>.html|.tsx|.jsx  standalone pages and React components shown in the web app's side panel
```

Agent-written skills and modules need an `integration.json`. Copies of enabled built-in integrations do not.

The daemon validates these files with the schemas in `packages/core` at startup and reloads a profile after each of its runs exits. Files hold what the agent reads or edits and what a user would want versioned. A profile's name, model override, and buddy live in the `profiles` table in the daemon's SQLite, keyed by the profile directory name, because only the daemon and the web app use them. The daemon creates missing rows and deletes orphaned ones each time it loads profiles. Short-lived runtime state (sessions, poll jobs, reminders) also lives in SQLite in the daemon's data dir. Profile modules run under Node's type stripping outside any package, so they may only `import type` from `@tetherbox/core` and get everything else from `ModuleContext`.

## Profile browser

Every profile has its own Chromium, driven with the `agent-browser` CLI. `apps/agent/bin/agent-browser` wraps the real CLI, and both agent runs and the daemon go through it:

- The first command launches the profile's Chromium with a persistent data dir at `~/.local/share/tetherbox/browser/<profileId>` in the agent user's home. Logins survive restarts. Chromium runs headed on a virtual display when `Xvfb` is installed, and exits after 15 minutes without a command.
- Each session attaches to that Chromium and pins its own tab. A run's session is `run-<runId>`, so concurrent turns share logins without sharing tabs. The daemon closes a run's tab when the run exits.
- `close` closes the session's tab. `delete-profile-data` stops the Chromium and deletes its data dir, which the daemon runs when a profile is deleted.

The user signs in to sites through `request_auth` with kind `browser-login`. The card asks the daemon to open the page in a `sign-in-<id>` session, and `BrowserSignIns` relays agent-browser's live view of that tab to the web app over a WebSocket at `/api/browser/sign-ins/<id>/stream` and sends pointer and keyboard input back. Credentials go from the user's browser to the page and never through a model. The sign-in follows popups its own tabs open. It ends when the user finishes or cancels, when nobody has watched it for a minute, after 30 minutes, when its last tab closes, or when another sign-in starts in the same profile.

## How the web app shows agent output

- `render_ui` renders a spec built from the `@tetherbox/ui` component catalog in `packages/core/src/ui-catalog.ts` inline in the reply.
- `present_artifact` opens an artifact from `artifacts/` in the side panel. HTML loads as-is in a sandboxed iframe. React artifacts load the runtime in `apps/web/src/artifact-runtime/`, which `vite.runtime.config.ts` builds to `public/artifact-runtime.js`. The runtime compiles the component with sucrase and provides React, recharts, lucide-react, and Tailwind.
- `show_file` displays an existing file. Images render inline, and markdown and PDF open in the side panel.

## Built-in tools vs integrations

Every profile gets the agent's built-in tools (`web_search`, `web_fetch`, `check_secret`, `fetch_with_secret`, `validate_profile`, `request_auth`, `list_integrations`, `copy_integration`, `enable_integration`, `disable_integration`, `present_artifact`, `show_file`, `render_ui`, and the poll-job and reminder tools) and the built-in skills in `apps/agent/skills/` (memory, cron and webhook files, writing skills and modules, wrapping CLIs, reverse-engineering APIs, writing artifacts, using the profile browser, connecting remote MCP servers). They describe the Tetherbox contract and change with the runtime, so they are never copied into profiles.

`packages/starters` holds opt-in, profile-specific skills and modules (CLIs, coding harnesses, services). These are the built-in integrations. Enabling one copies it into the profile so the agent can patch it. A built-in for a service with a hosted MCP server (Linear, Notion, Sentry, Jira) is a skill with an `mcpServer` entry: enabling it also writes `mcp/<id>.json`, and its setup is the MCP sign-in.

The integration catalog is the built-in integrations plus every agent-written integration in any loaded profile. Agent-written entries have ids of the form `<profileId>/<name>`, so two profiles can each have their own `linear`. Each way of adding something to a profile has one pathway:

- A user enables a built-in from profile settings. The daemon copies the template, validates its config fields, and records the id in `integrations`. Whenever the daemon copies an integration into a profile, it starts installing that integration's CLI if the CLI is missing and has an install command.
- The agent enables a built-in in a turn with `enable_integration`. It calls the same daemon operation as settings and returns missing config fields or the integration's setup requirements for `request_auth`.
- The agent follows `mcp-servers` for a vendor's hosted MCP server, `write-skill` for reusable workflows, `write-module` for modules, `wrap-cli` for CLI skills, and `profile-jobs` for cron jobs and webhooks.
- A user adds a remote MCP server from profile settings, and the agent adds one by writing `mcp/<name>.json` and calling `request_auth` with kind `mcp`. Either way the user signs in from a card. The daemon runs the MCP OAuth flow (discovery, dynamic client registration, PKCE, refresh) and stores the token as the profile's `MCP_<NAME>` OAuth login. Agent runs load the profile's servers into Pi's MCP extension with `codemode` exposure by default and connect through the secret proxy, which injects the token. Only remote (streamable HTTP) servers are supported.
- The agent copies a skill, module, cron job, or webhook from another profile with `copy_integration`. Credentials stay behind. Skill and module copies are exact, and the `integration_copies` table in SQLite records each one's source and the copy's hash, so a profile whose copy is unchanged while its source has changed shows an update in its settings. Job copies are file copies; a cron job drops its `sessionId`, and a webhook gets the target profile's URL.

A user removes a skill or module from profile settings, and the agent removes one with `disable_integration`. Both call the same daemon operation, which deletes the folder, drops the id from `integrations`, and clears its config.

Only the daemon writes `integrations` in `profile.json`. A built-in listed there without its folder is reported as a profile issue.

## Commands

```sh
pnpm install
pnpm typecheck     # tsc across the monorepo
pnpm build         # tsdown across the monorepo
pnpm lint          # oxlint
pnpm format        # oxfmt
pnpm dev           # daemon container and Vite dev server together
pnpm dev:daemon    # daemon and agent runs in a Linux container (docker/dev)
pnpm dev:web       # Vite dev server, proxied to the container
```

CI runs `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and `pnpm build`. There is no test suite yet.

Internal imports use `.ts` extensions so `node src/main.ts` runs without a build step. Packages that other workspaces import (`core`, `starters`) build to `dist/`, and turbo builds them before dependents typecheck.

## Engineering principles

- Keep the core runtime small: sessions and live event streaming, the secret proxy, OAuth, webhooks, cron, reminders, the poller, and the profile browser. Service integrations and coding harnesses belong in integrations.
- Validate input once at the boundary with zod, then pass typed values inward.
- Model variants as discriminated unions instead of objects full of optional fields.
- Prefer a CLI skill over an SDK dependency when a tool has a clean headless CLI.
- Make small, focused changes with clear names over clever abstractions.
- Apply the `typescript-best-practices` skill from pstack when reading or editing `.ts` files.

## Docs and comments

- Docs explain and instruct. Do not use them to log decisions, history, or rationale.
- Skip code comments unless the reader needs outside knowledge the code cannot show. Rewrite unclear code instead of explaining it.
- `TODO:` comments mark stubbed behavior. Remove the TODO when the behavior lands.
