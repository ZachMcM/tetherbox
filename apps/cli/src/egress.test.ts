import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
let dir: string;
let applyScript: string;

const getentStub = `#!/bin/sh
case "$1 $2" in
  "ahostsv4 api.example.com") printf '%s\\n' '192.0.2.10 STREAM api.example.com' '192.0.2.11 STREAM' ;;
  "ahostsv6 api.example.com") printf '%s\\n' '2001:db8::10 STREAM api.example.com' '::ffff:192.0.2.10 STREAM' ;;
  *) exit 2 ;;
esac
`;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "tetherbox-egress-"));
  const installer = await readFile(new URL("../install-vm.sh", import.meta.url), "utf8");
  const match = /<<'EGRESS'\n([\s\S]*?)\nEGRESS\n/.exec(installer);

  assert.ok(match?.[1], "install-vm.sh embeds the egress apply script");
  applyScript = join(dir, "egress-apply");
  await writeFile(applyScript, match[1]);
  await writeFile(join(dir, "getent"), getentStub);
  await chmod(join(dir, "getent"), 0o755);
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function render(allowlist: string, resolvConf = "") {
  await writeFile(join(dir, "allowlist"), allowlist);
  await writeFile(join(dir, "resolv.conf"), resolvConf);

  return run("sh", [applyScript, "--print", join(dir, "allowlist"), join(dir, "resolv.conf")], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}` },
  });
}

test("renders addresses, ranges, and resolved hostnames into the allow sets", async () => {
  const { stdout, stderr } = await render(
    [
      "# comment",
      "api.example.com  # trailing comment",
      "  100.64.0.0/10",
      "203.0.113.7",
      "fd7a:115c:a1e0::/48",
      "",
    ].join("\n"),
  );

  assert.equal(stderr, "");
  assert.match(
    stdout,
    /set allow_v4 \{ type ipv4_addr; flags interval; auto-merge; elements = \{ 100\.64\.0\.0\/10, 192\.0\.2\.10, 192\.0\.2\.11, 203\.0\.113\.7 \}; \}/,
  );
  assert.match(stdout, /elements = \{ 2001:db8::10, fd7a:115c:a1e0::\/48 \}/);
  assert.doesNotMatch(stdout, /::ffff:/);
});

test("allows DNS only to the configured name servers", async () => {
  const { stdout } = await render(
    "",
    "nameserver 127.0.0.53\nnameserver fe80::1%eth0\noptions edns0\n",
  );

  assert.match(stdout, /set dns_v4 \{[^}]*elements = \{ 127\.0\.0\.53 \}; \}/);
  assert.match(stdout, /set dns_v6 \{[^}]*elements = \{ fe80::1 \}; \}/);
  assert.match(stdout, /ip daddr @dns_v4 meta l4proto \{ tcp, udp \} th dport 53 accept/);
});

test("an empty allowlist blocks everything but loopback and DNS for the agent user", async () => {
  const { stdout } = await render("# nothing allowed\n");

  assert.match(stdout, /set allow_v4 \{ type ipv4_addr; flags interval; auto-merge; \}/);
  assert.match(stdout, /set allow_v6 \{ type ipv6_addr; flags interval; auto-merge; \}/);
  assert.match(stdout, /meta skuid "tetherbox-agent" jump agent/);
  assert.match(stdout, /oifname "lo" accept/);
  assert.match(stdout, /counter name "blocked" reject with icmpx admin-prohibited\n {2}\}/);
  assert.match(stdout, /^table inet tetherbox_egress\ndelete table inet tetherbox_egress\n/);
});

test("skips invalid and unresolvable entries with a warning", async () => {
  const { stdout, stderr } = await render(
    ["bad_host!", "10.0.0.0/40", "1.2.3", "missing.example.com", "198.51.100.0/24"].join("\n"),
  );

  assert.match(stderr, /skipping invalid entry: bad_host!/);
  assert.match(stderr, /skipping invalid entry: 10\.0\.0\.0\/40/);
  assert.match(stderr, /could not resolve 1\.2\.3/);
  assert.match(stderr, /could not resolve missing\.example\.com/);
  assert.match(stdout, /set allow_v4 \{[^}]*elements = \{ 198\.51\.100\.0\/24 \}; \}/);
});
