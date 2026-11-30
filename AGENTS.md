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
| `packages/starters` | Starters: templates for skills, CLIs, modules, and MCP servers that a profile can add. Adding one writes the same files the agent would.                 |

## Process model and trust boundaries

- The daemon runs as the `tetherbox` OS user and is the only process that can read secrets, OAuth tokens, or provider credentials.
- Agent runs get their input as JSON on stdin and stream newline-delimited `TurnStreamEvent` JSON lines on stdout. Nothing secret goes through their environment.
- Agent runs reach the daemon only through the internal Unix socket, authenticated by a per-run token. `createInternalApi` in `packages/core` defines those routes, and the daemon supplies the handlers.
- Integration secrets and OAuth logins belong to a profile. The daemon stores them per profile under `<dataDir>/profile-credentials/<profileId>/` and resolves every lookup (the secret proxy, `check_secret`, module `hasSecret`, webhook verification) in the run's or webhook's profile, so one profile never sees another's credentials. Deleting a profile deletes its credentials, and copying an integration's files never copies them. A user can copy one credential from another profile with "Use the same account as…" (`/api/profiles/<id>/credentials/copy`).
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
profile.json                     integration config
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

Every skill and module has an `integration.json`, including ones added from a starter.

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

## Built-in tools, integrations, and starters

Every profile gets the agent's built-in tools (`web_search`, `web_fetch`, `check_secret`, `fetch_with_secret`, `validate_profile`, `request_auth`, `add_starter`, `present_artifact`, `show_file`, `render_ui`, and the poll-job and reminder tools) and the built-in skills in `apps/agent/skills/` (memory, cron and webhook files, connecting remote MCP servers, wrapping CLIs, writing modules including reverse-engineering an API, writing skills, writing artifacts, using the profile browser). They describe the Tetherbox contract and change with the runtime, so they are never copied into profiles.

An integration is anything a profile can use, and the profile owns its files:

- **MCP server:** `mcp/<name>.json`.
- **CLI:** a skill whose `integration.json` has a `cli` entry.
- **Module:** `modules/<name>/`.
- **Skill:** `skills/<name>/` without a `cli` entry.

Profile settings and the create-profile form group integrations the same way.

A starter is a template in `packages/starters`. Adding one writes the integration's files, including its `integration.json` or the `mcp/<id>.json` server file, and saves its config fields in `profile.json`. From then on the profile owns that copy, and the agent can patch it. A user adds a starter from profile settings or while creating a profile, and the agent adds one with `add_starter`. Both call the same daemon operation, which also starts installing the integration's CLI when it is missing and has an install command, and returns missing config fields or the setup the user still has to do through `request_auth`.

To connect a service, the agent takes the first option that fits: a starter, the vendor's hosted MCP server (`mcp-servers`), the vendor's CLI (`wrap-cli`), then a module against its API, documented or reverse-engineered (`write-module`). It uses `write-skill` for reusable workflows and `profile-jobs` for cron jobs and webhooks.

Any remote MCP server can be added, not only starters. A user adds one from profile settings or while creating a profile, and the agent adds one by writing `mcp/<name>.json` and calling `request_auth` with kind `mcp`. Either way the user connects it from a card. A server's `auth` picks how: `oauth` (the default) runs the MCP OAuth flow with dynamic client registration, `oauth-client` uses an OAuth app the user registered with the vendor, whose client ID and secret are stored VM-wide as `MCP_<NAME>_CLIENT_ID` and `MCP_<NAME>_CLIENT_SECRET` with an `mcp-client` binding naming the server host they may be sent to, and `api-key` stores a token the user pastes. The daemon handles discovery, PKCE, and refresh, and keeps the credential as the profile's `MCP_<NAME>` OAuth login or proxy secret. Agent runs load the profile's servers into Pi's MCP extension with `codemode` exposure by default and connect through the secret proxy, which injects the token. Only remote (streamable HTTP) servers are supported.

A user removes an integration from profile settings, which deletes its files and saved config, and logs out an MCP server. The agent removes one by deleting its files. When a user wants something from another profile, the agent copies the files from that profile's directory. Credentials never travel with a copy.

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
