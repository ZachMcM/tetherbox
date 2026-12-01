#!/bin/sh
set -eu

output=$1
[ "$(uname -s)" = Linux ] || { printf '%s\n' 'Build VM artifacts on Linux.' >&2; exit 1; }
arch=$(node -p process.arch)
case "$arch" in
  x64|arm64) ;;
  *) printf 'Unsupported architecture %s\n' "$arch" >&2; exit 1 ;;
esac
node -e 'if (process.versions.node.split(".")[0] !== "24") process.exit(1)'
node_dir=$(dirname "$(dirname "$(node -p process.execPath)")")

mkdir -p "$output"
output=$(cd "$output" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

pnpm --filter @tetherbox/daemon deploy --prod "$stage/apps/daemon"
pnpm --filter @tetherbox/agent deploy --prod "$stage/apps/agent"
cp -R apps/web/dist "$stage/apps/web"
mkdir -p "$stage/node/bin" "$stage/node/lib/node_modules"
cp "$node_dir/bin/node" "$stage/node/bin/node"
cp -R "$node_dir/lib/node_modules/npm" "$stage/node/lib/node_modules/npm"
ln -s ../lib/node_modules/npm/bin/npm-cli.js "$stage/node/bin/npm"
ln -s ../lib/node_modules/npm/bin/npx-cli.js "$stage/node/bin/npx"
if [ -f "$node_dir/LICENSE" ]; then
  cp "$node_dir/LICENSE" "$stage/node/LICENSE"
fi

archive=tetherbox-linux-$arch.tar.gz
tar -czf "$output/$archive" -C "$stage" apps node
(cd "$output" && sha256sum "$archive" > "$archive.sha256")
