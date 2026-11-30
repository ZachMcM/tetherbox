---
name: wrap-cli
description: Wrap a mature CLI as a markdown skill invoked through bash.
---

# Wrapping a CLI as a skill

Use a CLI skill (`skills/<name>/SKILL.md`) when a tool has a clean headless CLI and its credentials can live in the profile's home directory.

If credentials must stay hidden from the agent process behind the daemon's domain-pinned secret proxy, or if the service only exposes an HTTP API, write a TypeScript module instead (see the `write-module` skill).

## Inspect the CLI first

1. Confirm the binary is available on `PATH` with `command -v <bin>`. If it is missing and can be installed in user space (such as `npm install -g --prefix "$TETHERBOX_AGENT_HOME/.local" <pkg>` or placing a binary in `$TETHERBOX_AGENT_HOME/.local/bin`, which is on `PATH`), install it yourself. `HOME` in a turn is this profile's own home, so a binary installed under `$HOME` is not on `PATH` and other profiles cannot use it. Only ask the user to install it on the VM when the tool requires root or a system package.
2. Read `<bin> --help` and each subcommand's `--help` instead of guessing flags.
3. Prefer non-interactive and machine-readable flags (`--json`, `--format json`, `--yes`, `--no-input`, `--non-interactive`). Avoid commands that open a pager or editor; pass `--no-pager` or set `PAGER=cat` when needed.

## Authentication and connection boundaries

External CLIs manage their own auth state under `HOME`, separate from the daemon's secret store. Each profile has its own `HOME` (`~/.local/share/tetherbox/profiles/<profileId>/home` in the `tetherbox-agent` user's home), so two profiles can sign in to the same CLI with different accounts.

- Never ask the user to paste tokens, API keys, cookies, or passwords in chat.
- Never store credentials in `SKILL.md`, `profile.json`, or memory.
- Document the CLI's non-interactive status check (such as `gh auth status` or `claude auth status`) in the skill and run it when commands fail with auth errors.
- When authentication is missing or expired, direct the user to sign in:
  - For a CLI that has an integration with a login command (built-in or written in any profile): call `request_auth` with kind `cli-login` and the integration id, then end your turn.
  - For any other wrapped CLI: have the user run the login command on the VM as `tetherbox-agent` over `tetherbox ssh` with `HOME` set to this profile's home, so the credentials land there.
- Some CLIs (such as Tailscale- or SSH-connected tools like `rex`, `paseo`, or `opencode`) have no login step and only need a remote host or URL. Ask the user for that non-secret host or URL once, store it in `profile.json` under `integrationConfig.<name>` (not in `MEMORY.md`, which gets summarized), and reference that config key in `skills/<name>/SKILL.md`.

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
- Login if missing or expired: call `request_auth` with kind `cli-login` and integration `<name>`

## Common commands

- ...
```

Keep recipes short and verified against the installed version on the VM.

## Manifest

Write `skills/<name>/integration.json` next to `SKILL.md`. When another profile adds this skill, the daemon uses it to install the CLI and the web app uses it to sign in. Do not include `id` or `kind`; the directory path sets both.

```json
{
  "name": "Example CLI",
  "category": "cli",
  "cli": {
    "binary": "example",
    "install": {
      "description": "Install example into ~/.local",
      "command": ["sh", "-c", "npm install -g --prefix \"$HOME/.local\" example-cli"]
    },
    "auth": {
      "checkCommand": ["example", "auth", "status"],
      "loginCommand": ["example", "auth", "login"],
      "configPaths": [".config/example"]
    }
  }
}
```

- `category` is `cli` for a tool and `harness` for a coding agent or remote workstation tool.
- `install.command` must be the exact user-space install you ran. Omit `install` when the binary needs root or a system package, and say so in `"setupNote"`.
- Omit `auth` when the CLI has no login. `checkCommand` must exit 0 only when signed in.
- `configPaths` lists the files or folders, relative to `HOME`, that hold the CLI's login. With it and `checkCommand`, a profile can copy another profile's login in one click. Omit it when you are unsure where the login lives.
- Declare each `integrationConfig.<name>` value the skill reads as a config field: `"configFields": [{ "key": "host", "kind": "host-port", "prompt": "...", "placeholder": "..." }]`. `kind` is `string`, `host-port`, or `url`.

## Validate before finishing

1. Run `validate_profile` and fix any reported issues, including ones in `integration.json`.
2. Commit the skill and its manifest in the profile repository.
