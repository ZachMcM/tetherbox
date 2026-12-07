#!/bin/sh
set -eu

package=$1
arch=$2
dir=$(cd "$(dirname "$package")" && pwd)
package=$(basename "$package")
case "$arch" in
  x64) platform=linux/amd64 ;;
  arm64) platform=linux/arm64 ;;
  *) printf 'Unknown architecture %s\n' "$arch" >&2; exit 1 ;;
esac
node_version=$(cat .node-version)

docker run --rm -i --platform "$platform" --memory=1g --memory-swap=1g \
  --add-host api.anthropic.com:127.0.0.1 \
  --mount "type=bind,src=$dir,dst=/release,readonly" "node:$node_version-bookworm-slim" \
  sh -s -- "$package" "$arch" <<'SMOKE'
set -eu

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates curl git openssl sudo >/dev/null

groupadd --system tetherbox
useradd --system --gid tetherbox --home-dir /var/lib/tetherbox tetherbox
useradd --create-home --gid tetherbox --home-dir /home/tetherbox-agent tetherbox-agent
install -d -o tetherbox -g tetherbox -m 0700 /var/lib/tetherbox
install -d -o tetherbox-agent -g tetherbox -m 0700 /home/tetherbox-agent
install -d -o tetherbox -g tetherbox -m 2770 /srv/tetherbox/bots /srv/tetherbox/sessions
install -d -o tetherbox-agent -g tetherbox -m 2770 /srv/tetherbox/integrations
install -d -o tetherbox -g tetherbox -m 0750 /run/tetherbox
install -d /opt/tetherbox/current
tar -xzf "/release/$1" -C /opt/tetherbox/current
ln -s /usr/local /opt/tetherbox/current/node
printf '%s\n' 'Defaults:tetherbox umask=0002' 'tetherbox ALL=(tetherbox-agent) NOPASSWD: ALL' > /etc/sudoers.d/tetherbox
chmod 0440 /etc/sudoers.d/tetherbox

stub=/opt/smoke
install -d "$stub"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=api.anthropic.com \
  -addext subjectAltName=DNS:api.anthropic.com \
  -keyout "$stub/key.pem" -out "$stub/cert.pem" 2>/dev/null
chmod 0644 "$stub/cert.pem"

# Speaks just enough of the Anthropic Messages streaming API for one Pi turn.
cat > "$stub/llm.mjs" <<'LLM'
import { readFileSync } from "node:fs";
import { createServer } from "node:https";

const reply = "SMOKE_TURN_OK";
const events = [
  ["message_start", { type: "message_start", message: { id: "msg_smoke", type: "message", role: "assistant", model: "claude-haiku-4-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
  ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
  ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: reply } }],
  ["content_block_stop", { type: "content_block_stop", index: 0 }],
  ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } }],
  ["message_stop", { type: "message_stop" }],
];

createServer({ key: readFileSync(process.argv[2]), cert: readFileSync(process.argv[3]) }, (req, res) => {
  req.resume();
  req.on("end", () => {
    console.log(`stub llm: ${req.method} ${req.url} x-api-key=${req.headers["x-api-key"] === "sk-ant-smoke" ? "injected" : "missing"}`);
    if (req.method !== "POST" || !req.url.startsWith("/v1/messages")) {
      res.writeHead(404, { "content-type": "application/json" }).end('{"type":"error"}');
      return;
    }
    if (req.headers["x-api-key"] !== "sk-ant-smoke") {
      res.writeHead(401, { "content-type": "application/json" }).end('{"type":"error"}');
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const [event, data] of events) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
    res.end();
  });
}).listen(443, "127.0.0.1");
LLM

# Samples the summed RSS of every process owned by the daemon and agent users until signalled.
cat > "$stub/memory.mjs" <<'MEMORY'
import { readdirSync, readFileSync } from "node:fs";

const [daemonUid, agentUid] = process.argv.slice(2);
let peakKb = 0;
let daemonHwmKb = 0;

function field(status, name) {
  return status.match(new RegExp(`^${name}:\\s+(\\S+)`, "m"))?.[1];
}

setInterval(() => {
  let totalKb = 0;
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
    try {
      const status = readFileSync(`/proc/${pid}/status`, "utf8");
      const uid = field(status, "Uid");
      if (uid !== daemonUid && uid !== agentUid) continue;
      totalKb += Number(field(status, "VmRSS") ?? 0);
      if (uid === daemonUid) daemonHwmKb = Math.max(daemonHwmKb, Number(field(status, "VmHWM") ?? 0));
    } catch {}
  }
  peakKb = Math.max(peakKb, totalKb);
}, 50);

process.on("SIGTERM", () => {
  console.log(`peak RSS of daemon + agent processes: ${Math.round(peakKb / 1024)} MiB`);
  console.log(`largest daemon-user process peak RSS (VmHWM): ${Math.round(daemonHwmKb / 1024)} MiB`);
  process.exit(0);
});
MEMORY

node "$stub/llm.mjs" "$stub/key.pem" "$stub/cert.pem" &
llm=$!

cd /opt/tetherbox/current
export PATH="$PWD/node/bin:$PATH"
export TETHERBOX_AGENT_USER=tetherbox-agent
export TETHERBOX_AGENT_ENTRY="$PWD/apps/agent/dist/main.mjs"
export TETHERBOX_WEB_DIR="$PWD/apps/web"
export NODE_EXTRA_CA_CERTS="$stub/cert.pem"
node --version
npm --version
test -f apps/web/index.html
test -d apps/agent/skills
test -d apps/daemon/node_modules/@tetherbox/starters/templates

node "$stub/memory.mjs" "$(id -u tetherbox)" "$(id -u tetherbox-agent)" &
memory=$!

sudo -u tetherbox -H --preserve-env=TETHERBOX_AGENT_USER,TETHERBOX_AGENT_ENTRY,TETHERBOX_WEB_DIR,NODE_EXTRA_CA_CERTS \
  sh -c 'umask 0002 && exec "$1" apps/daemon/dist/main.mjs serve' sh "$PWD/node/bin/node" &
daemon=$!
trap 'kill "$daemon" "$llm" "$memory" 2>/dev/null || true' EXIT

attempts=0
until curl -fsS http://127.0.0.1:8788/ -o /tmp/index.html 2>/dev/null; do
  attempts=$((attempts + 1))
  [ "$attempts" -lt 30 ]
  sleep 1
done
cmp /tmp/index.html apps/web/index.html
sudo -u tetherbox-agent -- test -w /run/tetherbox/internal.sock
sudo -u tetherbox-agent -- test ! -r /var/lib/tetherbox/app-token
api() {
  method=$1
  path=$2
  shift 2
  curl -fsS -X "$method" --oauth2-bearer "$(cat /var/lib/tetherbox/app-token)" \
    -H 'content-type: application/json' "$@" "http://127.0.0.1:8788/api$path"
}
api GET /auth/status | grep -q '"authenticated":true'

api PUT /secrets/ANTHROPIC_API_KEY \
  -d '{"value":"sk-ant-smoke","binding":{"kind":"llm","provider":"anthropic"}}' >/dev/null
api POST /bots \
  -d '{"id":"smoke","name":"Smoke","model":{"provider":"anthropic","id":"claude-haiku-4-5"}}' >/dev/null
session=$(api POST /bots/smoke/sessions -d '{"prompt":"Reply with the smoke marker."}' |
  node -e 'let body = ""; process.stdin.on("data", (d) => (body += d)).on("end", () => process.stdout.write(JSON.parse(body).session.id))')

attempts=0
while :; do
  state=$(api GET "/sessions/$session" | node -e '
    let body = "";
    process.stdin.on("data", (d) => (body += d)).on("end", () => {
      const { session, entries } = JSON.parse(body);
      const replied = JSON.stringify(entries).includes("SMOKE_TURN_OK");
      process.stdout.write(session.status === "error" ? "error" : replied && session.status === "idle" ? "done" : "waiting");
    });')
  [ "$state" = done ] && break
  if [ "$state" = error ] || [ "$attempts" -ge 120 ]; then
    printf 'turn did not complete (%s)\n' "$state" >&2
    api GET "/sessions/$session" >&2
    exit 1
  fi
  attempts=$((attempts + 1))
  sleep 1
done
echo "agent turn completed against the stub LLM"

kill -TERM "$memory"
wait "$memory"
SMOKE
