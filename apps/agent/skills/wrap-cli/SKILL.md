---
name: wrap-cli
description: Wrap a mature CLI as a markdown skill in the integrations directory invoked through bash.
---

# Wrapping a CLI as a skill

Call `list_integrations` and check for a starter before wrapping a CLI. Write `skills/<name>/SKILL.md` in the integrations directory for a headless CLI when no starter, hosted MCP server, or simple HTTP API module fits.

If credentials must stay hidden from the agent process behind the daemon's domain-pinned secret proxy, or if the service exposes a clean HTTP API and the CLI is heavy, write a zero-install TypeScript module instead (see the `write-module` skill).

## Stay within the 1 GB RAM VM budget

Tetherbox runs on a 1 GB RAM VPS. Wrap only small, one-shot CLI clients that call an external service or the user's workstation and exit, rather than local servers, browsers, or coding tools on the VM. If a CLI needs a large runtime or dependency tree, starts a persistent background daemon, runs heavy local compute, or could push the VM past 1 GB RAM, stop, explain the resource impact to the user, and confirm before installing or building it.

## Inspect the CLI first

1. Check for the binary with `command -v <bin>`. If it is missing, find the vendor's user-space install command for the manifest. If it needs root or a system package, use `setupNote` to explain what the user should install on the VM.
2. Read `<bin> --help` and each subcommand's `--help` instead of guessing flags.
3. Prefer non-interactive and machine-readable flags (`--json`, `--format json`, `--yes`, `--no-input`, `--non-interactive`). Avoid commands that open a pager or editor; pass `--no-pager` or set `PAGER=cat` when needed.

## Authentication and connection boundaries

CLI logins live in the agent user's shared `HOME`. Keep credentials out of chat, skill files, config, and memory. Document the CLI's non-interactive status check and run it on auth errors. For a manual login outside Tetherbox, use `setupNote` to explain how to sign in on the VM as `tetherbox-agent`.

## Skill layout

Write `skills/<name>/SKILL.md` in the integrations directory with YAML frontmatter and short, verified command recipes:

```markdown
---
name: <name>
description: <one-line summary of when to use this CLI>
---

# <name>

## Auth

- Check: `<bin> auth status`
- If login is missing or expired, call `request_setup` and end the turn.

## Common commands

- ...
```

Keep recipes short and verified against the installed version on the VM.

## Manifest

Write `skills/<name>/integration.json` next to `SKILL.md` in the integrations directory. The daemon uses it to install the CLI, and the web app uses it to sign in. Do not include `id` or `kind`; the directory path sets both.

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

- `install.command` is the user-space command run when the user clicks Install. Omit `install` when the binary needs root or a system package, and say so in `"setupNote"`.
- Omit `auth` when the CLI has no login. `checkCommand` must exit 0 only when signed in.
- Declare required non-secret values such as remote hosts in `configFields`. Field kinds are `string`, `host-port`, and `url`. Read the values from the prompt's integration config.
- Declare every daemon-managed secret the skill uses in `secrets` (see the `write-module` skill for the kinds), and a `connectionCheck` if the CLI can verify the connection. Use a `command` check that runs the CLI, or see the `write-module` skill for every check kind.

## Finish setup

1. Run `validate_bot` and fix any reported issues.
2. Call `request_setup` with `ref: { kind: "skill", id: "<name>" }` and a one-sentence `reason`, then end your turn. The user can install and sign in from the card.
3. After the user confirms setup, test with the CLI status check or a read-only command. If the skill uses a proxy-backed API secret, confirm it with `check_secret` and test it with `fetch_with_secret`.
