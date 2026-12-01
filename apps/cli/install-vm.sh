#!/bin/sh
set -eu
umask 022

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

runtime_command() {
  PATH=/usr/local/bin:/usr/bin:/bin command -v "$1"
}

version=$1
exposure=$2
case "$version" in
  ''|*[!0-9A-Za-z.-]*|[!0-9]*) fail 'Invalid release version.' ;;
esac
case "$exposure" in
  private|funnel) ;;
  *) fail 'Invalid Tailscale exposure mode.' ;;
esac
[ "$(id -u)" = 0 ] || fail 'Run the VM installer as root.'
[ "$(uname -s)" = Linux ] || fail 'Tetherbox requires a Linux VM.'
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) fail 'Tetherbox supports x86-64 and ARM64 Linux VMs.' ;;
esac
getconf GNU_LIBC_VERSION >/dev/null 2>&1 || fail 'This release requires glibc.'
[ -d /run/systemd/system ] || fail 'This release requires a running systemd instance.'
command -v flock >/dev/null || fail 'Install flock (util-linux) and rerun the installer.'
command -v sudo >/dev/null || fail 'Install sudo and rerun the installer.'

base=/opt/tetherbox
install -d -m 0755 "$base" "$base/releases"
exec 9>"$base/install.lock"
flock -n 9 || fail 'Another Tetherbox installation is in progress.'
temp=$(mktemp -d "$base/.install.XXXXXX")
trap 'rm -rf "$temp"' EXIT
trap 'exit 1' HUP INT TERM

. /etc/os-release
case "${ID:-}" in
  debian|ubuntu)
    set -- ca-certificates curl git xvfb xauth
    if ! runtime_command chromium >/dev/null && ! runtime_command chromium-browser >/dev/null; then
      if [ "$ID" = debian ]; then
        set -- "$@" chromium
      fi
    fi
    for package do
      if [ "$(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null)" != installed ]; then
        apt-get update
        DEBIAN_FRONTEND=noninteractive apt-get install -y "$@"
        break
      fi
    done
    ;;
esac
for dependency in curl git Xvfb xauth; do
  runtime_command "$dependency" >/dev/null || fail "Install $dependency under /usr/local/bin, /usr/bin, or /bin."
done
browser=$(runtime_command chromium || runtime_command chromium-browser || true)
[ -n "$browser" ] || fail 'Install a native Chromium binary and put chromium or chromium-browser under /usr/local/bin, /usr/bin, or /bin.'
if [ "${ID:-}" = ubuntu ] && [ "$browser" = /usr/bin/chromium-browser ] &&
  dpkg-query -W chromium-browser >/dev/null 2>&1; then
  fail 'The Ubuntu Chromium Snap requires a login session. Put a native Chromium binary under /usr/local/bin, /usr/bin, or /bin.'
fi
case "$(readlink -f "$browser")" in
  /usr/bin/snap|/snap/*) fail 'Put a native Chromium binary on PATH to use it from the daemon.' ;;
esac

release="$base/releases/$version"
archive="tetherbox-linux-$arch.tar.gz"
downloads="https://github.com/ZachMcM/tetherbox/releases/download/v$version"
if [ ! -d "$release" ]; then
  printf 'Downloading Tetherbox %s for Linux %s.\n' "$version" "$arch"
  curl -fsSL --retry 3 "$downloads/$archive" -o "$temp/$archive"
  curl -fsSL --retry 3 "$downloads/$archive.sha256" -o "$temp/$archive.sha256"
  (cd "$temp" && sha256sum --check --strict "$archive.sha256")
  mkdir "$temp/runtime"
  tar -xzf "$temp/$archive" --no-same-owner -C "$temp/runtime"
  "$temp/runtime/node/bin/node" -e 'require("node:sqlite")'
  mv -T "$temp/runtime" "$release"
fi

if ! getent group tetherbox >/dev/null; then
  groupadd --system tetherbox
fi
if ! id tetherbox >/dev/null 2>&1; then
  useradd --system --gid tetherbox --home-dir /var/lib/tetherbox --shell /usr/sbin/nologin tetherbox
fi
if ! id tetherbox-agent >/dev/null 2>&1; then
  useradd --create-home --gid tetherbox --home-dir /home/tetherbox-agent --shell /bin/bash tetherbox-agent
fi
for identity in tetherbox:/var/lib/tetherbox tetherbox-agent:/home/tetherbox-agent; do
  user=${identity%%:*}
  home=${identity#*:}
  [ "$(id -gn "$user")" = tetherbox ] &&
    [ "$(getent passwd "$user" | cut -d: -f6)" = "$home" ] ||
    fail "Existing user $user must have primary group tetherbox and home $home."
done

install -d -o tetherbox -g tetherbox -m 0700 /var/lib/tetherbox
install -d -o tetherbox-agent -g tetherbox -m 0700 /home/tetherbox-agent
install -d -m 0755 /srv/tetherbox
install -d -o tetherbox -g tetherbox -m 2770 /srv/tetherbox/profiles /srv/tetherbox/integrations /srv/tetherbox/sessions

cat > "$temp/sudoers" <<'SUDOERS'
Defaults:tetherbox umask=0002
tetherbox ALL=(tetherbox-agent) NOPASSWD: ALL
SUDOERS
visudo -cf "$temp/sudoers"
install -m 0440 "$temp/sudoers" /etc/sudoers.d/tetherbox
sudo -u tetherbox -- sudo -n -H -u tetherbox-agent -- true
sudo -u tetherbox-agent -- test ! -r /var/lib/tetherbox

cat > "$temp/tetherbox.service" <<'UNIT'
[Unit]
Description=Tetherbox daemon
After=network.target

[Service]
Type=simple
User=tetherbox
Group=tetherbox
UMask=0002
RuntimeDirectory=tetherbox
RuntimeDirectoryMode=0750
WorkingDirectory=/opt/tetherbox/current
Environment=PATH=/opt/tetherbox/current/node/bin:/usr/local/bin:/usr/bin:/bin
Environment=TETHERBOX_AGENT_USER=tetherbox-agent
Environment=TETHERBOX_AGENT_ENTRY=/opt/tetherbox/current/apps/agent/dist/main.mjs
Environment=TETHERBOX_WEB_DIR=/opt/tetherbox/current/apps/web
Environment=TETHERBOX_LLM_OAUTH_LOOPBACK=false
ExecStart=/opt/tetherbox/current/node/bin/node /opt/tetherbox/current/apps/daemon/dist/main.mjs serve
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

point_release() {
  ln -s "$2" "$temp/$1"
  mv -Tf "$temp/$1" "$base/$1"
}

ready() {
  systemctl is-active --quiet tetherbox &&
    curl -fsS --max-time 2 http://127.0.0.1:8788/ -o /dev/null &&
    sudo -u tetherbox-agent -- test -w /run/tetherbox/internal.sock
}

current=$(readlink "$base/current" || true)
if [ "$current" != "$release" ] ||
  ! cmp -s "$temp/tetherbox.service" /etc/systemd/system/tetherbox.service || ! ready; then
  install -m 0644 "$temp/tetherbox.service" /etc/systemd/system/tetherbox.service
  systemctl daemon-reload
  systemctl stop tetherbox
  point_release current "$release"

  if systemctl start tetherbox; then
    attempts=0
    until ready 2>/dev/null; do
      attempts=$((attempts + 1))
      [ "$attempts" -lt 30 ] || break
      sleep 1
    done
  fi
  if ! ready; then
    journalctl -u tetherbox -n 25 --no-pager >&2 || true
    systemctl stop tetherbox
    last_good=$(readlink "$base/last-good" || true)
    if [ -n "$last_good" ] && [ "$last_good" != "$release" ]; then
      point_release current "$last_good"
      systemctl start tetherbox || true
    fi
    fail 'Tetherbox did not start. Check journalctl -u tetherbox and rerun the installer.'
  fi
fi
point_release last-good "$release"
systemctl enable tetherbox

if ! command -v tailscale >/dev/null; then
  curl -fsSL --retry 3 https://tailscale.com/install.sh -o "$temp/tailscale-install.sh"
  sh "$temp/tailscale-install.sh"
fi
systemctl enable --now tailscaled
node="$release/node/bin/node"
if ! tailscale status --json | "$node" -e '
  const status = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  process.exitCode = status.BackendState === "Running" ? 0 : 1
'; then
  printf '%s\n' 'Join your tailnet using the sign-in URL from Tailscale.'
  tailscale up
fi

dns=$(tailscale status --json | "$node" -e '
  const dns = JSON.parse(require("node:fs").readFileSync(0, "utf8")).Self?.DNSName
  if (!dns) throw new Error("Tailscale did not return a DNS name")
  process.stdout.write(dns.replace(/\.$/, ""))
')

configure_proxy() {
  mode=$1
  port=$2
  upstream=$3
  target="http://127.0.0.1:$upstream"
  tailscale serve status --json > "$temp/serve.json"
  "$node" -e '
    const [file, host, target, mode] = process.argv.slice(1)
    const config = JSON.parse(require("node:fs").readFileSync(file, "utf8")) ?? {}
    const handlers = Object.entries(config.Web?.[host]?.Handlers ?? {})
    const port = host.split(":").at(-1)
    const publicListener = Boolean(config.AllowFunnel?.[host])
    if (Object.values(config.Foreground ?? {}).some((serve) => serve.TCP?.[port])) {
      console.error("Tailscale port " + port + " is in use by a foreground listener.")
      process.exit(1)
    }
    if (handlers.length === 0 && !config.TCP?.[port] && !publicListener) {
      process.exit(0)
    }
    if (handlers.length === 1 && handlers[0][0] === "/" &&
        handlers[0][1].Proxy === target && config.TCP?.[port]?.HTTPS &&
        publicListener === (mode === "funnel")) {
      process.exit(0)
    }
    console.error("Tailscale listener " + host + " is already configured. Inspect it with tailscale serve status.")
    process.exit(1)
  ' "$temp/serve.json" "$dns:$port" "$target" "$mode"
  tailscale "$mode" --bg --https="$port" "$target"
}

configure_proxy serve 443 8788
if [ "$exposure" = funnel ]; then
  configure_proxy funnel 8443 8787
  printf '\nPublic webhook base URL  https://%s:8443\n' "$dns"
fi

printf '\nTetherbox app  https://%s/\n' "$dns"
printf 'App token      '
cat /var/lib/tetherbox/app-token
