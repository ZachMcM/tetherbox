# Install and update Tetherbox

## Requirements

On your workstation:

- Node.js 22.12 or later
- OpenSSH
- A Tailscale account, with the workstation connected to the tailnet where you plan to run Tetherbox

On the VM:

- Linux with glibc and systemd, on x86-64 or ARM64
- At least 1 GB RAM. That covers the core. Size up if you plan to install heavier CLIs or run many turns at once.
- SSH access from your workstation and sudo. See [Connect to your VM over SSH](ssh.md).

Debian and Ubuntu setup installs `ca-certificates`, `curl`, and `git` automatically. On other eligible distros, provide `curl`, `git`, and Tailscale before setup.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/ZachMcM/tetherbox/main/install.sh | sh
```

The script installs the `tetherbox` CLI into `~/.local/bin` and starts the VM setup wizard. Pass an SSH alias directly with `sh -s -- homebox`, or set `TETHERBOX_NO_SETUP=1` to install only the CLI.

The wizard checks the VM, shows what it plans to install or update, and asks before applying changes. Follow any SSH, sudo, or [Tailscale sign-in](tailscale.md) prompts. Setup downloads the pinned Node 24 release and VM runtime tarball from GitHub Releases and verifies their SHA-256 checksums.

When it finishes, open the HTTPS URL the wizard prints and sign in with the app token. In the app, connect a model provider, create a bot, and start a session.

Use `tetherbox install --yes <alias>` to skip the plan confirmation. SSH and sudo prompts, and any Tailscale sign-in, still apply.

If setup is interrupted, rerun `tetherbox install`. The installer remembers the last successfully configured SSH alias. The app token, SQLite database, credentials, bots, integrations, sessions, and CLI logins stay on the VM. Credential files are readable by the daemon account and stored in plaintext at rest.

See [Troubleshoot VM setup](troubleshooting.md) for failed installs, daemon logs, and app token recovery.

## Receive webhooks

The app uses private Tailscale Serve on HTTPS port 443. To receive webhooks from the public internet, run `tetherbox funnel on`, or pass `--funnel` to the installer. It sets up Funnel on port 8443 for the webhook server, subject to your tailnet policy. Run `tetherbox funnel off` to turn it off. Both commands use the saved VM unless you pass an SSH alias.

## Update

```sh
tetherbox update
```

The command updates the workstation CLI from GitHub Releases and applies the matching daemon, agent, web app, and dependencies on the saved VM. It uses the existing SSH alias and Tailscale configuration. If the new service fails its health check, the VM attempts to restore the last healthy release. The CLI stays updated, and you can rerun the same command after fixing the error.

Use `tetherbox update --prerelease` to include release candidates, or `tetherbox update --version <version>` (or `TETHERBOX_VERSION=<version>` with `install.sh`) to install a specific release or release candidate.
