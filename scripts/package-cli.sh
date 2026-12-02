#!/bin/sh
set -eu

version=$1
output=$2
mkdir -p "$output"
output=$(cd "$output" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

pnpm --filter @tetherbox/cli pack --pack-destination "$stage"
tar -xzf "$stage/"*.tgz -C "$stage"
cp README.md "$stage/package/README.md"
node_version=$(cat .node-version)
printf '%s\n' "$node_version" | grep -Eq '^24\.[0-9]+\.[0-9]+$'
sed "s/@TETHERBOX_NODE_VERSION@/$node_version/g" apps/cli/install-vm.sh > "$stage/package/install-vm.sh"
cd "$stage/package"
npm pkg set "version=$version"
npm pkg delete private
npm pack --pack-destination "$output"
