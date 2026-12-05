#!/bin/sh
set -eu

main() {
  fail() {
    printf '%s\n' "$*" >&2
    exit 1
  }

  need_cmd() {
    command -v "$1" >/dev/null 2>&1 || fail "Install $1 and retry."
  }

  need_cmd curl
  need_cmd tar
  need_cmd node

  if ! node -e '
    const [major, minor] = process.versions.node.split(".").map(Number)
    process.exit(major > 22 || (major === 22 && minor >= 12) ? 0 : 1)
  '; then
    fail "Tetherbox CLI requires Node.js 22.12 or later (found $(node --version))."
  fi

  releases_base=${TETHERBOX_RELEASE_BASE_URL:-https://github.com/ZachMcM/tetherbox/releases}
  releases_base=${releases_base%/}

  if [ -n "${TETHERBOX_VERSION:-}" ]; then
    version=${TETHERBOX_VERSION#v}
  else
    latest_url=$(curl -fsSL --retry 3 -o /dev/null -w '%{url_effective}' "$releases_base/latest")
    case "$latest_url" in
      */releases/tag/v*) version=${latest_url##*/releases/tag/v} ;;
      *) fail "Could not resolve the latest Tetherbox release from $releases_base/latest." ;;
    esac
  fi

  case "$version" in
    ''|*[!0-9A-Za-z.-]*|[!0-9]*) fail "Invalid release version: $version" ;;
  esac

  install_dir=${TETHERBOX_INSTALL_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/tetherbox}
  bin_dir=${TETHERBOX_BIN_DIR:-$HOME/.local/bin}
  release_dir="$install_dir/releases/$version"

  temp=$(mktemp -d "${TMPDIR:-/tmp}/tetherbox-install.XXXXXX")
  trap 'rm -rf "$temp"' EXIT
  trap 'exit 1' HUP INT TERM

  archive=tetherbox-cli.tar.gz
  download_base="$releases_base/download/v$version"

  printf 'Installing Tetherbox CLI %s...\n' "$version"
  curl -fsSL --retry 3 "$download_base/$archive" -o "$temp/$archive"
  curl -fsSL --retry 3 "$download_base/SHA256SUMS" -o "$temp/SHA256SUMS"

  node -e '
    const { createHash } = require("node:crypto")
    const { readFileSync } = require("node:fs")
    const [sumsFile, archiveFile, archiveName] = process.argv.slice(1)
    const lines = readFileSync(sumsFile, "utf8").split(/\r?\n/)
    const match = lines
      .map((line) => line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/))
      .find((parts) => parts && parts[2] === archiveName)
    if (!match) {
      console.error(`Checksum for ${archiveName} was not found in SHA256SUMS.`)
      process.exit(1)
    }
    const actual = createHash("sha256").update(readFileSync(archiveFile)).digest("hex")
    if (actual !== match[1].toLowerCase()) {
      console.error(`Checksum mismatch for ${archiveName}.`)
      process.exit(1)
    }
  ' "$temp/SHA256SUMS" "$temp/$archive" "$archive"

  mkdir -p "$temp/cli"
  tar -xzf "$temp/$archive" --no-same-owner -C "$temp/cli"
  chmod 0755 "$temp/cli/dist/main.mjs"

  extracted_version=$("$temp/cli/dist/main.mjs" --version)
  if [ "$extracted_version" != "$version" ]; then
    fail "Downloaded CLI reported version $extracted_version instead of $version."
  fi

  mkdir -p "$install_dir/releases" "$bin_dir"
  rm -rf "$release_dir"
  mv "$temp/cli" "$release_dir"
  ln -sfn "$release_dir" "$install_dir/current"
  ln -sfn "$install_dir/current/dist/main.mjs" "$bin_dir/tetherbox"

  rm -rf "$temp"
  trap - EXIT HUP INT TERM

  case ":${PATH:-}:" in
    *":$bin_dir:"*) ;;
    *) printf 'Add %s to your PATH to run tetherbox directly.\n' "$bin_dir" ;;
  esac

  if [ -n "${TETHERBOX_NO_SETUP:-}" ]; then
    printf 'Installed tetherbox %s to %s/tetherbox.\n' "$version" "$bin_dir"
    return 0
  fi

  if [ -t 1 ] && (exec </dev/tty) 2>/dev/null; then
    exec "$bin_dir/tetherbox" install "$@" </dev/tty
  elif [ "$#" -gt 0 ]; then
    exec "$bin_dir/tetherbox" install "$@"
  else
    printf "Installed tetherbox %s to %s/tetherbox. Run 'tetherbox install' to set up a VM.\n" "$version" "$bin_dir"
  fi
}

main "$@"
