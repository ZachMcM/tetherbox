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

if [ "$phase" != funnel ] && [ "$phase" != egress ]; then
  version=$2
  case "$version" in
    ''|*[!0-9A-Za-z.-]*|[!0-9]*) fail 'Invalid release version.' ;;
  esac
  release="$base/releases/$version"
fi
[ "$(id -u)" = 0 ] || fail 'Run the VM installer as root.'
if [ "$phase" = update ] || [ "$phase" = funnel ] || [ "$phase" = egress ]; then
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

  if [ -f "$egress_dropin" ]; then
    write_egress_files
  fi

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

egress_allowlist=/etc/tetherbox/egress-allowlist
egress_apply="$base/egress-apply"
egress_dropin=/etc/systemd/system/tetherbox.service.d/egress.conf

write_egress_files() {
  cat > "$temp/egress-apply" <<'EGRESS'
#!/bin/sh
# Loads the nftables policy that limits tetherbox-agent to /etc/tetherbox/egress-allowlist.
# With --print ALLOWLIST RESOLV_CONF, prints the ruleset instead of loading it.
set -eu

if [ "${1:-}" = --print ]; then
  allowlist=$2
  resolv=$3
else
  allowlist=/etc/tetherbox/egress-allowlist
  resolv=/etc/resolv.conf
fi

warn() {
  printf 'tetherbox-egress: %s\n' "$*" >&2
}

is_cidr() {
  case "$1" in
    */*/*) return 1 ;;
    */*) bits=${1#*/}; addr=${1%/*} ;;
    *) bits=; addr=$1 ;;
  esac
  case "$bits" in
    *[!0-9]*) return 1 ;;
  esac
  case "$addr" in
    *:*)
      case "$addr" in *[!0-9A-Fa-f:.]*) return 1 ;; esac
      [ -z "$bits" ] || [ "$bits" -le 128 ]
      ;;
    *)
      printf '%s\n' "$addr" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$' || return 1
      [ -z "$bits" ] || [ "$bits" -le 32 ]
      ;;
  esac
}

is_hostname() {
  printf '%s\n' "$1" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*\.?$'
}

addresses=$(mktemp)
servers=$(mktemp)
trap 'rm -f "$addresses" "$servers"' EXIT

if [ -f "$allowlist" ]; then
  sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$allowlist" | while IFS= read -r entry || [ -n "$entry" ]; do
    [ -n "$entry" ] || continue
    if is_cidr "$entry"; then
      printf '%s\n' "$entry"
    elif is_hostname "$entry"; then
      resolved=$( { getent ahostsv4 "$entry"; getent ahostsv6 "$entry"; } 2>/dev/null |
        awk '$1 !~ /^::ffff:/ { print $1 }' | sort -u)
      if [ -z "$resolved" ]; then
        warn "could not resolve $entry"
      else
        printf '%s\n' "$resolved"
      fi
    else
      warn "skipping invalid entry: $entry"
    fi
  done > "$addresses"
fi
if [ -f "$resolv" ]; then
  awk '$1 == "nameserver" { sub(/%.*/, "", $2); print $2 }' "$resolv" > "$servers"
fi

elements() {
  family=$1
  file=$2
  if [ "$family" = v6 ]; then
    list=$(grep ':' "$file" | sort -u | paste -sd, - || true)
  else
    list=$(grep -v ':' "$file" | sort -u | paste -sd, - || true)
  fi
  if [ -n "$list" ]; then
    printf ' elements = { %s };' "$(printf '%s' "$list" | sed 's/,/, /g')"
  fi
}

ruleset() {
  cat <<NFT
table inet tetherbox_egress
delete table inet tetherbox_egress
table inet tetherbox_egress {
  counter blocked {}
  set allow_v4 { type ipv4_addr; flags interval; auto-merge;$(elements v4 "$addresses") }
  set allow_v6 { type ipv6_addr; flags interval; auto-merge;$(elements v6 "$addresses") }
  set dns_v4 { type ipv4_addr; flags interval; auto-merge;$(elements v4 "$servers") }
  set dns_v6 { type ipv6_addr; flags interval; auto-merge;$(elements v6 "$servers") }
  chain agent {
    oifname "lo" accept
    ct state established,related accept
    ip daddr @dns_v4 meta l4proto { tcp, udp } th dport 53 accept
    ip6 daddr @dns_v6 meta l4proto { tcp, udp } th dport 53 accept
    ip daddr @allow_v4 accept
    ip6 daddr @allow_v6 accept
    meta l4proto tcp counter name "blocked" reject with tcp reset
    counter name "blocked" reject with icmpx admin-prohibited
  }
  chain output {
    type filter hook output priority filter; policy accept;
    meta skuid "tetherbox-agent" jump agent
  }
}
NFT
}

if [ "${1:-}" = --print ]; then
  ruleset
else
  ruleset | nft -f -
fi
EGRESS
  install -m 0755 "$temp/egress-apply" "$egress_apply"

  cat > "$temp/tetherbox-egress.service" <<'UNIT'
[Unit]
Description=Tetherbox agent egress policy
Wants=network-online.target
After=network-online.target nftables.service
Before=tetherbox.service

[Service]
Type=oneshot
ExecStart=/opt/tetherbox/egress-apply

[Install]
WantedBy=multi-user.target
UNIT
  install -m 0644 "$temp/tetherbox-egress.service" /etc/systemd/system/tetherbox-egress.service

  cat > "$temp/tetherbox-egress.timer" <<'UNIT'
[Unit]
Description=Refresh the Tetherbox agent egress allowlist

[Timer]
OnActiveSec=5min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
UNIT
  install -m 0644 "$temp/tetherbox-egress.timer" /etc/systemd/system/tetherbox-egress.timer

  install -d -m 0755 "${egress_dropin%/*}"
  cat > "$temp/egress.conf" <<'UNIT'
[Unit]
Requires=tetherbox-egress.service
After=tetherbox-egress.service
UNIT
  install -m 0644 "$temp/egress.conf" "$egress_dropin"
}

seed_egress_allowlist() {
  install -d -m 0755 "${egress_allowlist%/*}"
  [ -e "$egress_allowlist" ] && return
  cat > "$temp/egress-allowlist" <<'ALLOWLIST'
# Hosts that tetherbox-agent may connect to while `tetherbox egress on` is active.
# One entry per line: a hostname, an IPv4 or IPv6 address, or a CIDR range.
# Hostnames resolve to addresses every 5 minutes. Rules match addresses, so every site that
# shares an allowed address is reachable too.
# Apply edits now with `tetherbox egress on`.

# GitHub CLI skill. Any allowed GitHub host also lets a run push data to another GitHub account.
# github.com
# api.github.com
# objects.githubusercontent.com
# release-assets.githubusercontent.com

# Rex and Orca skills over Tailscale
# 100.64.0.0/10
# fd7a:115c:a1e0::/48

# ntfy skill
# ntfy.sh
ALLOWLIST
  install -m 0644 "$temp/egress-allowlist" "$egress_allowlist"
}

egress_status() {
  if [ -f "$egress_dropin" ] && nft list table inet tetherbox_egress >/dev/null 2>&1; then
    blocked=$(nft list counter inet tetherbox_egress blocked | awk '$1 == "packets" { print $2 }')
    printf 'Agent egress  restricted (%s packets blocked since the last refresh)\n' "${blocked:-0}"
  elif [ -f "$egress_dropin" ]; then
    printf 'Agent egress  restricted, but the policy is not loaded. Run tetherbox egress on.\n'
  else
    printf 'Agent egress  open\n'
  fi
  printf 'Allowlist     %s\n' "$egress_allowlist"
  entries=
  if [ -f "$egress_allowlist" ]; then
    entries=$(sed -e 's/#.*//' -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e '/^$/d' -e 's/^/  /' "$egress_allowlist")
  fi
  printf '%s\n' "${entries:-  (empty)}"
}

toggle_egress() {
  state=$1
  id tetherbox-agent >/dev/null 2>&1 || fail 'The tetherbox-agent user is missing. Run tetherbox install first.'
  case "$state" in
    on)
      if ! command -v nft >/dev/null; then
        case "${ID:-}" in
          debian|ubuntu)
            apt-get update
            DEBIAN_FRONTEND=noninteractive apt-get install -y nftables
            ;;
          *) fail 'Install nftables and retry.' ;;
        esac
      fi
      seed_egress_allowlist
      write_egress_files
      "$egress_apply" || fail 'The egress policy did not load. Check the allowlist and rerun tetherbox egress on.'
      systemctl daemon-reload
      systemctl enable tetherbox-egress.service
      systemctl enable tetherbox-egress.timer
      systemctl restart tetherbox-egress.timer
      egress_status
      ;;
    off)
      rm -f "$egress_dropin"
      rmdir "${egress_dropin%/*}" 2>/dev/null || true
      systemctl disable --now tetherbox-egress.timer 2>/dev/null || true
      systemctl disable tetherbox-egress.service 2>/dev/null || true
      rm -f /etc/systemd/system/tetherbox-egress.service /etc/systemd/system/tetherbox-egress.timer "$egress_apply"
      systemctl daemon-reload
      if command -v nft >/dev/null && nft list table inet tetherbox_egress >/dev/null 2>&1; then
        nft delete table inet tetherbox_egress
      fi
      egress_status
      ;;
    status) egress_status ;;
    *) fail 'Egress state must be on, off, or status.' ;;
  esac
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
  egress) toggle_egress "$2" ;;
  *) fail 'Unknown installer step.' ;;
esac
