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

check_platform() {
  [ "$(uname -s)" = Linux ] || fail 'Tetherbox requires a Linux VM.'
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64|arm64) arch=arm64 ;;
    *) fail 'Tetherbox supports x86-64 and ARM64 Linux VMs.' ;;
  esac
  getconf GNU_LIBC_VERSION >/dev/null 2>&1 || fail 'This release requires glibc.'
  [ -d /run/systemd/system ] || fail 'This release requires a running systemd instance.'
  command -v flock >/dev/null || fail 'Install flock (util-linux) and retry.'
  command -v sudo >/dev/null || fail 'Install sudo and retry.'
  . /etc/os-release
}

packages_to_install() {
  case "${ID:-}" in
    debian|ubuntu)
      set -- ca-certificates curl git jq
      for package do
        if [ "$(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null)" != installed ]; then
          printf '%s\n' "$package"
        fi
      done
      ;;
  esac
}

check_dependencies() {
  for dependency in curl git; do
    runtime_command "$dependency" >/dev/null || fail "Install $dependency under /usr/local/bin, /usr/bin, or /bin."
  done
}

base=/opt/tetherbox
phase=$1
check_platform
if [ "$phase" = probe ]; then
  case "${ID:-}" in
    debian|ubuntu) ;;
    *) check_dependencies ;;
  esac
  packages=$(packages_to_install)
  current=$(readlink "$base/current" || true)
  tailscale=present
  runtime_command tailscale >/dev/null || tailscale=missing
  printf '%s\n' tetherbox-probe "${ID:-linux}" "$arch" "${current##*/}" "$tailscale"
  if [ -n "$packages" ]; then
    printf '%s\n' "$packages"
  fi
  exit 0
fi

if [ "$phase" != funnel ]; then
  version=$2
  case "$version" in
    ''|*[!0-9A-Za-z.-]*|[!0-9]*) fail 'Invalid release version.' ;;
  esac
  release="$base/releases/$version"
fi
[ "$(id -u)" = 0 ] || fail 'Run the VM installer as root.'
if [ "$phase" = update ] || [ "$phase" = funnel ]; then
  [ -d "$base/last-good" ] || fail 'No healthy Tetherbox install was found on this VM. Run tetherbox install first.'
fi

install -d -m 0755 "$base" "$base/releases"
exec 9>"$base/install.lock"
flock -n 9 || fail 'Another Tetherbox installation is in progress.'
temp=$(mktemp -d "$base/.install.XXXXXX")
trap 'rm -rf "$temp"' EXIT
trap 'exit 1' HUP INT TERM

install_node() {
  node_version='@TETHERBOX_NODE_VERSION@'
  case "$node_version" in
    24.*) ;;
    *) fail 'The installer needs the pinned Node version from a packaged CLI release.' ;;
  esac

  node_dir="$base/node/$node_version"
  if [ ! -d "$node_dir" ]; then
    printf 'Installing Node.js %s for Linux %s.\n' "$node_version" "$arch"
    node_archive="node-v$node_version-linux-$arch.tar.gz"
    node_url="https://nodejs.org/dist/v$node_version"
    curl -fsSL --retry 3 "$node_url/$node_archive" -o "$temp/$node_archive"
    curl -fsSL --retry 3 "$node_url/SHASUMS256.txt" -o "$temp/SHASUMS256.txt"
    awk -v archive="$node_archive" '$2 == archive' "$temp/SHASUMS256.txt" > "$temp/node.sha256"
    (cd "$temp" && sha256sum --check --strict node.sha256)
    mkdir "$temp/node"
    tar -xzf "$temp/$node_archive" --no-same-owner --strip-components=1 -C "$temp/node"
    test "$("$temp/node/bin/node" --version)" = "v$node_version"
    install -d -m 0755 "$base/node"
    mv -T "$temp/node" "$node_dir"
  fi
}

download_runtime() {
  install_node
  archive="tetherbox-linux-$arch.tar.gz"
  release_url="https://github.com/ZachMcM/tetherbox/releases/download/v$version"
  printf 'Fetching Tetherbox %s for Linux %s.\n' "$version" "$arch"
  curl -fsSL --retry 3 "$release_url/$archive" -o "$temp/$archive"
  curl -fsSL --retry 3 "$release_url/SHA256SUMS" -o "$temp/SHA256SUMS"
  awk -v archive="$archive" '$2 == archive' "$temp/SHA256SUMS" > "$temp/runtime.sha256"
  [ -s "$temp/runtime.sha256" ] || fail "Checksum for $archive was not found in SHA256SUMS."
  (cd "$temp" && sha256sum --check --strict runtime.sha256)
  mkdir "$temp/runtime"
  tar -xzf "$temp/$archive" --no-same-owner -C "$temp/runtime"
  ln -s "$node_dir" "$temp/runtime/node"
  "$temp/runtime/node/bin/node" -e 'require("node:sqlite")'
  mv -T "$temp/runtime" "$release"
}

install_runtime() {
  packages=$(packages_to_install)
  if [ -n "$packages" ]; then
    apt-get update
    printf '%s\n' "$packages" | xargs env DEBIAN_FRONTEND=noninteractive apt-get install -y
  fi
  check_dependencies

  if [ ! -d "$release" ]; then
    download_runtime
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
  if [ -d /srv/tetherbox/profiles ]; then
    rmdir /srv/tetherbox/bots 2>/dev/null || true
    [ -e /srv/tetherbox/bots ] || mv -T /srv/tetherbox/profiles /srv/tetherbox/bots
  fi
  install -d -o tetherbox -g tetherbox -m 2770 /srv/tetherbox/bots /srv/tetherbox/sessions
  install -d -o tetherbox-agent -g tetherbox -m 2770 /srv/tetherbox/integrations

  fix_repo_ownership() {
    (
      LC_ALL=C
      export LC_ALL
      if [ -d /srv/tetherbox/integrations/.git ] && [ ! -L /srv/tetherbox/integrations/.git ]; then
        chown -R -h tetherbox-agent:tetherbox /srv/tetherbox/integrations/.git
      fi
      for bot_dir in /srv/tetherbox/bots/*; do
        bot_name=${bot_dir##*/}
        case "$bot_name" in
          ''|[!a-z0-9]*|*[!a-z0-9-]*) continue ;;
        esac
        [ "${#bot_name}" -le 63 ] || continue
        if [ -d "$bot_dir" ] && [ ! -L "$bot_dir" ]; then
          chown -h tetherbox-agent:tetherbox "$bot_dir"
          if [ -d "$bot_dir/.git" ] && [ ! -L "$bot_dir/.git" ]; then
            chown -R -h tetherbox-agent:tetherbox "$bot_dir/.git"
          fi
        fi
      done
    )
  }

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

  unit=/etc/systemd/system/tetherbox.service
  last_good_unit="$base/last-good.service"
  current=$(readlink "$base/current" || true)
  last_good=$(readlink "$base/last-good" || true)
  if [ "$current" != "$release" ] || ! cmp -s "$temp/tetherbox.service" "$unit" || ! ready; then
    if [ -n "$last_good" ] && [ "$current" = "$last_good" ] && [ ! -f "$last_good_unit" ] && [ -f "$unit" ]; then
      install -m 0644 "$unit" "$temp/last-good.service"
      mv -f "$temp/last-good.service" "$last_good_unit"
    fi
    install -m 0644 "$temp/tetherbox.service" "$unit"
    systemctl daemon-reload
    systemctl stop tetherbox
    fix_repo_ownership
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
      if [ -n "$last_good" ] && [ "$last_good" != "$release" ]; then
        rollback=1
      elif [ -n "$last_good" ] && [ -f "$last_good_unit" ] && ! cmp -s "$last_good_unit" "$unit"; then
        rollback=1
      else
        rollback=0
      fi
      if [ "$rollback" = 1 ]; then
        if [ -f "$last_good_unit" ]; then
          install -m 0644 "$last_good_unit" "$unit"
          systemctl daemon-reload || true
        fi
        point_release current "$last_good"
        systemctl start tetherbox || true
      fi
      fail 'Tetherbox did not start. Check journalctl -u tetherbox and rerun the installer.'
    fi
  else
    fix_repo_ownership
  fi
  install -m 0644 "$temp/tetherbox.service" "$temp/last-good.service"
  mv -f "$temp/last-good.service" "$last_good_unit"
  point_release last-good "$release"
  systemctl enable tetherbox
}

listener_state() {
  mode=$1
  port=$2
  target="http://127.0.0.1:$3"
  "$tailscale_bin" serve status --json > "$temp/serve.json"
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
      process.stdout.write("free")
      process.exit(0)
    }
    if (handlers.length === 1 && handlers[0][0] === "/" &&
        handlers[0][1].Proxy === target && config.TCP?.[port]?.HTTPS &&
        publicListener === (mode === "funnel")) {
      process.stdout.write("configured")
      process.exit(0)
    }
    console.error("Tailscale listener " + host + " is already configured. Inspect it with tailscale serve status.")
    process.exit(1)
  ' "$temp/serve.json" "$dns:$port" "$target" "$mode"
}

configure_proxy() {
  mode=$1
  port=$2
  upstream=$3
  listener_state "$mode" "$port" "$upstream" >/dev/null
  "$tailscale_bin" "$mode" --bg --https="$port" "http://127.0.0.1:$upstream"
}

read_tailnet_dns() {
  "$tailscale_bin" status --json | "$node" -e '
    const status = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    const dns = status.Self?.DNSName
    if (status.BackendState !== "Running" || !dns) throw new Error("The VM has not joined a tailnet")
    process.stdout.write(dns.replace(/\.$/, ""))
  '
}

public_url_file=/var/lib/tetherbox/public-url

write_public_url() {
  printf 'https://%s:8443\n' "$dns" > "$public_url_file"
  chown tetherbox:tetherbox "$public_url_file"
  chmod 0644 "$public_url_file"
}

enable_public_webhooks() {
  configure_proxy funnel 8443 8787
  write_public_url
  printf '\nPublic webhook base URL  https://%s:8443\n' "$dns"
}

toggle_funnel() {
  state=$1
  case "$state" in
    on|off) ;;
    *) fail 'Funnel state must be on or off.' ;;
  esac
  systemctl is-active --quiet tetherbox || fail 'Tetherbox is not running. Check journalctl -u tetherbox.'
  tailscale_bin=$(runtime_command tailscale) || fail 'Tailscale is not installed. Run tetherbox install first.'
  node="$base/current/node/bin/node"
  dns=$(read_tailnet_dns)

  if [ "$state" = on ]; then
    enable_public_webhooks
    return
  fi
  rm -f "$public_url_file"
  listener=$(listener_state funnel 8443 8787)
  if [ "$listener" = free ]; then
    printf 'Public webhooks are already off.\n'
  else
    "$tailscale_bin" funnel --https=8443 off
    printf 'Public webhooks are off.\n'
  fi
}

configure_network() {
  exposure=$1
  case "$exposure" in
    private|funnel) ;;
    *) fail 'Invalid Tailscale exposure mode.' ;;
  esac
  if [ "$(readlink "$base/current")" != "$release" ] ||
    [ "$(readlink "$base/last-good")" != "$release" ] ||
    ! systemctl is-active --quiet tetherbox; then
    fail 'The selected Tetherbox release is not running. Rerun the installation.'
  fi
  if ! tailscale_bin=$(runtime_command tailscale); then
    curl -fsSL --retry 3 https://tailscale.com/install.sh -o "$temp/tailscale-install.sh"
    sh "$temp/tailscale-install.sh"
    tailscale_bin=$(runtime_command tailscale) || fail 'Tailscale was not found on the system PATH after installation.'
  fi
  systemctl enable --now tailscaled
  node="$release/node/bin/node"
  if ! "$tailscale_bin" status --json | "$node" -e '
    const status = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    process.exitCode = status.BackendState === "Running" ? 0 : 1
  '; then
    printf '%s\n' 'Join your tailnet using the sign-in URL from Tailscale.'
    "$tailscale_bin" up
  fi

  dns=$(read_tailnet_dns)

  configure_proxy serve 443 8788
  if [ "$exposure" = funnel ]; then
    enable_public_webhooks
  elif [ "$(listener_state funnel 8443 8787 2>/dev/null || true)" = configured ]; then
    write_public_url
  fi

  printf '\nTetherbox app  https://%s/\n' "$dns"
  printf 'App token      '
  cat /var/lib/tetherbox/app-token
}

case "$phase" in
  install) install_runtime ;;
  update)
    for link in current last-good; do
      target=$(readlink "$base/$link" || true)
      installed=${target##*/}
      if [ -n "$installed" ] &&
        [ "$(printf '%s\n' "${installed%%-*}" "$version" | LC_ALL=C sort -V | tail -n 1)" != "$version" ]; then
        fail "VM release $installed is newer than $version."
      fi
    done
    install_runtime
    ;;
  network) configure_network "$3" ;;
  funnel) toggle_funnel "$2" ;;
  *) fail 'Unknown installer step.' ;;
esac
