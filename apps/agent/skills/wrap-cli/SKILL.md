---
name: wrap-cli
description: Wrap a mature CLI as a markdown skill in the integrations directory invoked through bash.
---

# Wrapping a CLI as a skill

Call `list_integrations` first and check for a starter. Write `skills/<name>/SKILL.md` in the integrations directory for a small, one-shot headless CLI when no starter, hosted MCP server, or simple HTTP API module fits. If credentials must stay behind the daemon's domain-pinned proxy, write a module instead (`write-module`).

When both a module starter and a CLI starter cover a service, install the module. For GitHub, use the `github` module rather than the `gh` skill: a CLI's login sits in the shared `HOME`, where every agent run can read it.

## Authentication and layout

- CLI logins live in the agent user's shared `HOME`. Keep credentials out of chat, skill files, config, and memory.
- For manual login outside Tetherbox, explain in `"setupNote"` how to sign in on the VM as `tetherbox-agent`.
- Write `skills/<name>/SKILL.md` with YAML frontmatter (`name`, one-line `description`), the auth status check (call `request_setup` if missing/expired), and short verified non-interactive command recipes.

## Manifest

Write `skills/<name>/integration.json` next to `SKILL.md`. Omit `id` and `kind`; the directory path sets both.

```json
{
  "name": "Example CLI",
  "cli": {
    "binary": "example",
    "install": {
      "description": "Install example into ~/.local",
      "command": ["sh", "-c", "npm install -g --prefix \"$HOME/.local\" example-cli"]
    },
    "auth": {
      "checkCommand": ["example", "auth", "status"],
      "loginCommand": ["example", "auth", "login"]
    }
  }
}
```

- `install.command`: user-space install command. Omit `install` if root or a system package is required, and explain in `"setupNote"`.
- Omit `auth` if the CLI has no login. `checkCommand` must exit 0 only when signed in.
- Declare required non-secret values in `configFields` (`string`, `host-port`, `url`); read them from the prompt's integration config.
- Declare any daemon-managed `secrets` or `connectionCheck` (see `write-module` for kinds).

## Finish setup

1. Run `validate_bot` and fix any issues.
2. Call `request_setup` with `ref: { kind: "skill", id: "<name>" }` and a one-sentence `reason`.
3. After the user confirms setup, test with the CLI status check or a read-only command (and `check_secret` / `fetch_with_secret` if proxy-backed).
