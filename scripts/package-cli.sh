#!/bin/sh
set -eu

version=$1
output=$2
mkdir -p "$output"
output=$(cd "$output" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

node_version=$(cat .node-version)
printf '%s\n' "$node_version" | grep -Eq '^24\.[0-9]+\.[0-9]+$'

cp -R apps/cli/dist "$stage/dist"
chmod 0755 "$stage/dist/main.mjs"
sed "s/@TETHERBOX_NODE_VERSION@/$node_version/g" apps/cli/install-vm.sh > "$stage/install-vm.sh"
cp LICENSE README.md "$stage/"
node -e '
  const [version, dest] = process.argv.slice(1)
  const manifest = {
    name: "@tetherbox/cli",
    version,
    type: "module",
    license: "MIT",
    bin: { tetherbox: "./dist/main.mjs" },
    engines: { node: ">=22.12.0" },
  }
  require("node:fs").writeFileSync(dest, JSON.stringify(manifest, null, 2) + "\n")
' "$version" "$stage/package.json"

tar -czf "$output/tetherbox-cli.tar.gz" -C "$stage" dist install-vm.sh package.json LICENSE README.md
