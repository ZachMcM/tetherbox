#!/bin/sh
set -eu

version=$1
assets=$2
output=$3
mkdir -p "$output"
output=$(cd "$output" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

cp "$assets/tetherbox-linux-x64.tar.gz" "$assets/tetherbox-linux-arm64.tar.gz" "$stage/"
cp LICENSE "$stage/"
cat > "$stage/package.json" <<'MANIFEST'
{
  "name": "@tetherbox/runtime",
  "description": "Prebuilt Linux runtime for Tetherbox",
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/ZachMcM/tetherbox.git"
  },
  "os": ["linux"],
  "cpu": ["x64", "arm64"],
  "libc": "glibc",
  "engines": {"node": "24.x"},
  "files": ["tetherbox-linux-x64.tar.gz", "tetherbox-linux-arm64.tar.gz"]
}
MANIFEST
cd "$stage"
npm pkg set "version=$version"
npm pack --pack-destination "$output"
