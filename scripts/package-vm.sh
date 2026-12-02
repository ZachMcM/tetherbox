#!/bin/sh
set -eu

output=$1
[ "$(uname -s)" = Linux ] || { printf '%s\n' 'Build VM artifacts on Linux.' >&2; exit 1; }
arch=$(node -p process.arch)
case "$arch" in
  x64|arm64) ;;
  *) printf 'Unsupported architecture %s\n' "$arch" >&2; exit 1 ;;
esac
test "$(node -p process.versions.node)" = "$(cat .node-version)"

mkdir -p "$output"
output=$(cd "$output" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

pnpm --filter @tetherbox/daemon deploy --prod "$stage/apps/daemon"
pnpm --filter @tetherbox/agent deploy --prod "$stage/apps/agent"
cp -R apps/web/dist "$stage/apps/web"
tar -czf "$output/tetherbox-linux-$arch.tar.gz" -C "$stage" apps
