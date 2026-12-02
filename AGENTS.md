# Tetherbox

Tetherbox is a self-hosted personal assistant for engineers. It runs on a user's Linux VM and runs each turn in a Pi SDK session with Code Mode enabled.

## Layout

| Path                | What it is                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/daemon`       | Always-on service. Owns secrets, SQLite session state, the internal, app, and public Hono servers, cron, the background poller, and spawning agent runs. |
| `apps/agent`        | Pi SDK runner. The daemon spawns one process per turn as an unprivileged OS user. Ships the built-in tools and skills and the `agent-browser` wrapper.   |
| `apps/web`          | Vite + React SPA using TanStack Router, TanStack Query, `@tetherbox/ui`, and `@tetherbox/core/app`. Served by the daemon over Tailscale Serve.           |
| `apps/cli`          | `tetherbox` CLI that runs on the user's machine and drives the VM over an SSH alias.                                                                     |
| `apps/marketing`    | Next.js marketing site with Vercel Web Analytics and Speed Insights. Reuses `@tetherbox/ui` theme tokens and the `Buddy` component.                      |
| `packages/core`     | Shared zod schemas, branded ids, the TS module contract, and the typed internal and app RPC APIs and clients.                                            |
| `packages/ui`       | Shared shadcn/ui (`base-nova`) component library and Tailwind v4 theme tokens used by `apps/web`.                                                        |
| `packages/starters` | Templates for skills, CLIs, modules, and MCP servers that users can install.                                                                             |

## Where things live

- **Profile files:** `profileLayout` in `packages/core/src/paths.ts` names them, and `apps/daemon/src/profiles/registry.ts` loads and validates them. Profiles group sessions and control which VM-wide integrations they load. `integrationsLayout` names the files loaded by `apps/daemon/src/profiles/integrations.ts`.
- **Credentials:** `apps/daemon/src/credentials/` stores secrets, OAuth app client credentials, and OAuth logins for the VM. `apps/daemon/src/proxy/` injects them into outgoing requests.
- **RPC APIs:** `packages/core/src/api/` defines the internal routes agent runs call and the app routes the web app calls. The daemon's handlers are in `apps/daemon/src/servers/`.
- **Agent runtime:** `apps/agent/src/session.ts` builds the Pi session, `tools.ts` defines the built-in tools, `mcp.ts` connects the profile's enabled remote MCP servers, and `apps/agent/skills/` holds the built-in skills that explain the profile contract to the agent.
- **CLIs and the browser:** `apps/daemon/src/clis/` (installs and sign-ins) and `apps/daemon/src/browser/`.

## Invariants

- The daemon is the only process that reads stored secrets, OAuth tokens, and provider credentials. Agent runs never get them in their environment, stdin, or files. For an LLM OAuth login, the agent gets only a placeholder token shaped like the real one.
- CLI logins and browser sessions live under the agent user's real `HOME`. All runs share those logins and the Chromium data directory at `$HOME/.local/share/tetherbox/browser`.
- Secrets reach agent runs only as requests through the secret proxy (`/proxy/<host>/...`) or the LLM proxy (`/llm/<provider>/...`), and only to the hosts they are pinned to.
- Agent runs take JSON input on stdin, stream newline-delimited `TurnStreamEvent` JSON on stdout, and reach the daemon only through the internal Unix socket with their run token.
- The daemon never imports or runs code from the integrations directory. Integration modules load only inside agent runs, under Node's type stripping outside any package, so they may only `import type` from `@tetherbox/core` and get everything else from `ModuleContext`.
- The app and public servers listen on localhost by default. The app server requires the daemon's `app-token` on `/api/*`, and every route on the public server is internet-facing.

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
pnpm dev:marketing # marketing site on http://localhost:3100
```

CI runs `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and `pnpm build`. There is no test suite.

Internal imports use `.ts` extensions so `node src/main.ts` runs without a build step. Packages that other workspaces import (`core`, `starters`) build to `dist/`, and turbo builds them before dependents typecheck.

## Engineering principles

- Keep the core runtime small: sessions and live event streaming, the secret proxy, OAuth, webhooks, cron, reminders, the poller, and the VM browser. Service integrations and coding harnesses belong in integrations.
- Validate input once at the boundary with zod, then pass typed values inward.
- Model variants as discriminated unions instead of objects full of optional fields.
- Prefer a CLI skill over an SDK dependency when a tool has a clean headless CLI.
- Make small, focused changes with clear names over clever abstractions.
- Apply the `typescript-best-practices` skill from pstack when reading or editing `.ts` files.

## Docs and comments

- Docs explain and instruct. Do not use them to log decisions, history, or rationale.
- Skip code comments unless the reader needs outside knowledge the code cannot show. Rewrite unclear code instead of explaining it.
- `TODO:` comments mark stubbed behavior. Remove the TODO when the behavior lands.
