---
name: wrap-cli
description: Wrap a mature CLI as a markdown skill invoked through bash.
---

# Wrapping a CLI as a skill

Write `skills/<name>/SKILL.md` in the integrations directory for a headless CLI when neither a starter nor a hosted MCP server fits.

If credentials must stay hidden from the agent process behind the daemon's domain-pinned secret proxy, or if the service only exposes an HTTP API, write a TypeScript module instead (see the `write-module` skill).

## Inspect the CLI first

1. Check for the binary with `command -v <bin>`. Install a missing binary in `$HOME/.local/bin` or use the package's user-space installer. If it needs root or a system package, ask the user to install it on the VM.
2. Read `<bin> --help` and each subcommand's `--help` instead of guessing flags.
3. Prefer non-interactive and machine-readable flags (`--json`, `--format json`, `--yes`, `--no-input`, `--non-interactive`). Avoid commands that open a pager or editor; pass `--no-pager` or set `PAGER=cat` when needed.

## Authentication and connection boundaries

CLIs share the agent user's `HOME` across profiles. Keep CLI logins under that home and credentials out of chat, skill files, config, and memory. Document the CLI's non-interactive status check and run it on auth errors. For a manual login outside Tetherbox, use `setupNote` to explain how to sign in on the VM as `tetherbox-agent`.

## Skill layout

Write `skills/<name>/SKILL.md` with YAML frontmatter and short, verified command recipes:

```markdown
---
name: <name>
description: <one-line summary of when to use this CLI>
---

# <name>

## Auth

- Check: `<bin> auth status`
- If login is missing or expired, show the integration setup link and end the turn.

## Common commands

- ...
```

Keep recipes short and verified against the installed version on the VM.

## Manifest

Write `skills/<name>/integration.json` next to `SKILL.md`. The daemon uses it to install the CLI, and the web app uses it to sign in. Do not include `id` or `kind`; the directory path sets both.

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

- `install.command` must be the exact user-space install you ran. Omit `install` when the binary needs root or a system package, and say so in `"setupNote"`.
- Omit `auth` when the CLI has no login. `checkCommand` must exit 0 only when signed in.
- Declare required non-secret values such as remote hosts in `configFields`. Field kinds are `string`, `host-port`, and `url`. Read the values from the prompt's integration config or the integrations directory's `config.json`.
- Declare any daemon-managed `secrets` and a `connectionCheck` if the CLI can verify the connection.

## Finish setup

1. Run `validate_profile` and fix any reported issues.
2. Call `show_setup_link` with `target: { kind: "integration", ref: { kind: "skill", id: "<name>" } }` and a one-sentence `reason`, then end your turn.
3. After the user confirms setup, test with the CLI status check or a read-only command. If the skill uses a proxy-backed API secret, confirm it with `check_secret` and test it with `fetch_with_secret`.
