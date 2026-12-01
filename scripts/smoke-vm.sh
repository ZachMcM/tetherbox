#!/bin/sh
set -eu

archive=$1
dir=$(cd "$(dirname "$archive")" && pwd)
archive=$(basename "$archive")
case "$archive" in
  tetherbox-linux-x64.tar.gz) platform=linux/amd64 ;;
  tetherbox-linux-arm64.tar.gz) platform=linux/arm64 ;;
  *) printf 'Unknown archive %s\n' "$archive" >&2; exit 1 ;;
esac
(cd "$dir" && sha256sum --check "$archive.sha256")

docker run --rm -i --platform "$platform" --mount "type=bind,src=$dir,dst=/release,readonly" debian:12-slim \
  sh -s -- "$archive" <<'SMOKE'
set -eu

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates chromium curl git sudo xvfb xauth >/dev/null

groupadd --system tetherbox
useradd --system --gid tetherbox --home-dir /var/lib/tetherbox tetherbox
useradd --create-home --gid tetherbox tetherbox-agent
install -d -o tetherbox -g tetherbox -m 0700 /var/lib/tetherbox
install -d -o tetherbox -g tetherbox -m 2770 /srv/tetherbox/profiles /srv/tetherbox/integrations /srv/tetherbox/sessions
install -d -o tetherbox -g tetherbox -m 0750 /run/tetherbox
install -d /opt/tetherbox/current
tar -xzf "/release/$1" -C /opt/tetherbox/current
echo 'tetherbox ALL=(tetherbox-agent) NOPASSWD: ALL' > /etc/sudoers.d/tetherbox
chmod 0440 /etc/sudoers.d/tetherbox

cd /opt/tetherbox/current
export PATH="$PWD/node/bin:$PATH"
export TETHERBOX_AGENT_USER=tetherbox-agent
export TETHERBOX_AGENT_ENTRY="$PWD/apps/agent/dist/main.mjs"
export TETHERBOX_WEB_DIR="$PWD/apps/web"
node --version
npm --version
test -f apps/web/index.html
test -d apps/agent/skills
test -d apps/daemon/node_modules/@tetherbox/starters/templates
sudo -u tetherbox -H --preserve-env=TETHERBOX_AGENT_USER,TETHERBOX_AGENT_ENTRY,TETHERBOX_WEB_DIR \
  "$PWD/node/bin/node" apps/daemon/dist/main.mjs serve &
daemon=$!
trap 'kill "$daemon" 2>/dev/null || true' EXIT

attempts=0
until curl -fsS http://127.0.0.1:8788/ -o /tmp/index.html; do
  attempts=$((attempts + 1))
  [ "$attempts" -lt 30 ]
  sleep 1
done
cmp /tmp/index.html apps/web/index.html
sudo -u tetherbox-agent -- test -w /run/tetherbox/internal.sock
sudo -u tetherbox-agent -- test ! -r /var/lib/tetherbox/app-token
curl -fsS --oauth2-bearer "$(cat /var/lib/tetherbox/app-token)" \
  http://127.0.0.1:8788/api/auth/status | grep -q '"authenticated":true'

sudo -u tetherbox-agent -H -- env PATH="$PATH" TETHERBOX_BROWSER_SESSION=smoke \
  "$PWD/apps/agent/bin/agent-browser" open http://127.0.0.1:8788/
sudo -u tetherbox-agent -H -- env PATH="$PATH" TETHERBOX_BROWSER_SESSION=smoke \
  "$PWD/apps/agent/bin/agent-browser" close
SMOKE
