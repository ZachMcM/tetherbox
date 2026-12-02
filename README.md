# tetherbox

Lean, self-hosted personal agent control plane for engineers. Code Mode by default, profile-isolated Pi sessions, webhooks, cron, and remote coding-harness dispatch.

## Install on a VM

You need Node.js 22.12 or later and OpenSSH on your workstation, a Tailscale account, and a Linux VM you can reach by SSH with sudo access. Connect your workstation to the tailnet where you plan to run Tetherbox.

```sh
npx @tetherbox/cli@latest install
```

Enter your [VM's SSH alias](https://github.com/ZachMcM/tetherbox/blob/main/docs/ssh.md) or pass it as the argument. The wizard checks the VM, shows what it plans to install or update, and asks before applying changes. Follow any SSH, sudo, or [Tailscale sign-in](https://github.com/ZachMcM/tetherbox/blob/main/docs/tailscale.md) prompts. Open the HTTPS URL the wizard prints and sign in with the app token. In the app, connect a model provider, create a profile, and start a session.

Use `install --yes <alias>` to skip the plan confirmation. SSH and sudo prompts, and any Tailscale sign-in, still apply.

The native installer targets x86-64 and ARM64 VMs with glibc and systemd. Debian setup installs Chromium automatically. On Ubuntu, provide a native Chromium executable named `chromium` or `chromium-browser` under `/usr/local/bin`, `/usr/bin`, or `/bin` before setup. On other eligible distros, also provide `curl`, `git`, Xvfb, `xauth`, and Tailscale. Setup provisions a pinned Node 24 release and npm on the VM as needed.

The app uses private Tailscale Serve on HTTPS port 443. To receive webhooks from the public internet, explicitly run the installer with `--funnel`. It sets up Funnel on port 8443 for the webhook server, subject to your tailnet policy. To turn it off, run `sudo tailscale funnel --https=8443 off` on the VM.

If setup is interrupted, rerun `npx @tetherbox/cli@latest install`. The installer remembers the last successfully configured SSH alias. The app token, SQLite database, credentials, profiles, integrations, sessions, and browser logins stay on the VM. Credential files are readable by the daemon account and stored in plaintext at rest.

See [Troubleshoot VM setup](https://github.com/ZachMcM/tetherbox/blob/main/docs/troubleshooting.md) for failed installs, daemon logs, and app token recovery.

## Update Tetherbox

Run:

```sh
tetherbox update
```

If you used `npx` for setup and the command is unavailable in your shell, run `npx @tetherbox/cli@latest update` once. The updater installs the CLI globally so you can use `tetherbox update` thereafter. It needs write access to your npm global prefix.

The command updates the workstation CLI to the latest stable release and applies the matching daemon, agent, web app, and dependencies on the saved VM. It uses the existing SSH alias and Tailscale configuration. If the new service fails its health check, the VM attempts to restore the last healthy release. The CLI stays updated, and you can rerun the same command after fixing the error.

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

Set `TETHERBOX_DEV_APP_PORT` or `TETHERBOX_DEV_PUBLIC_PORT` to publish the container on other host ports (`pnpm dev` forwards `TETHERBOX_DEV_APP_PORT` to Vite automatically; set `VITE_API_TARGET` when running `pnpm dev:web` separately). Daemon state, profiles, and the agent user's home live in Docker volumes. Running `docker compose -f docker/dev/compose.yaml down -v` resets them.

After changing dependencies or source in `core` or `starters`, restart `pnpm dev` to rebuild the daemon image.

See [AGENTS.md](AGENTS.md) for the repo layout and architecture.

## Cut a release

The release workflow takes the version from the Git tag. It builds the CLI and packs the prebuilt Linux x86-64 and ARM64 payloads into `@tetherbox/runtime`. After testing the package on both architectures, it publishes the runtime to npm, then publishes the matching `@tetherbox/cli`. The installer fetches the exact runtime version from npm on the VM. A prerelease tag such as `v0.1.0-rc.1` uses npm's `next` dist-tag. A stable tag such as `v0.1.0` uses `latest`.

Before the first automated publish, create the public `@tetherbox/runtime` and `@tetherbox/cli` packages under an npm scope you control. For the runtime, run `pnpm build` using the Node version in `.node-version`, then run `sh scripts/package-vm.sh <assets-dir>` on Linux x64 and ARM64, and collect both archives in the same directory. Then use `sh scripts/package-runtime.sh 0.1.0-rc.0 <assets-dir> /tmp/tetherbox-release` to pack the runtime. Build the CLI with `pnpm --filter @tetherbox/cli build` and use `sh scripts/package-cli.sh 0.1.0-rc.0 /tmp/tetherbox-release` to pack a bootstrap prerelease. Publish each package tarball with `npm publish --access public --tag bootstrap <tarball>`. In each package's npm settings, add a GitHub Actions trusted publisher for `ZachMcM/tetherbox` and `release.yml`, with direct publish enabled. Configure it immediately before running the first tag release.

Before promoting a release candidate, run `npx @tetherbox/cli@next install` against clean Debian and Ubuntu VMs on both architectures. Verify browser login to the app through Serve, provider sign-in, one streamed turn, and one browser action. Reboot and rerun the installer to verify the service and saved state. The workflow's Debian container smoke test checks the packaged daemon, app, authentication, Unix socket permissions, and Chromium without a tailnet account.
