import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { Command } from "commander";
import { registerUpdate } from "./commands/update.ts";
import {
  cliArchiveName,
  compareVersions,
  parseReleaseTagFromUrl,
  parseSha256Sum,
  resolveTargetVersion,
  verifySha256,
} from "./releases.ts";

const execFileAsync = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, "../../..");

async function startServer(handler: RequestListener): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer(handler);

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });

  const address = server.address() as AddressInfo;

  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

async function stopServer(server: Server): Promise<void> {
  await new Promise<void>((resolveClose, rejectClose) => {
    server.close((error) => {
      if (error !== undefined) {
        rejectClose(error);
      } else {
        resolveClose();
      }
    });
  });
}

async function createFakeCliTarball(version: string, outputDir: string): Promise<Buffer> {
  const stage = join(outputDir, `stage-${version}`);
  const distDir = join(stage, "dist");

  await mkdir(distDir, { recursive: true });
  await writeFile(
    join(distDir, "main.mjs"),
    `#!/usr/bin/env node
if (process.argv.includes("--version")) {
  console.log(${JSON.stringify(version)});
} else {
  console.log("ARGS:" + process.argv.slice(2).join(" "));
}
`,
  );
  await chmod(join(distDir, "main.mjs"), 0o755);
  await writeFile(
    join(stage, "package.json"),
    JSON.stringify({ name: "@tetherbox/cli", version, type: "module" }),
  );
  await writeFile(join(stage, "install-vm.sh"), "#!/bin/sh\necho ok\n");

  const archivePath = join(outputDir, `${version}-${cliArchiveName}`);

  await execFileAsync("tar", [
    "-czf",
    archivePath,
    "-C",
    stage,
    "dist",
    "package.json",
    "install-vm.sh",
  ]);

  return readFile(archivePath);
}

describe("releases helpers", () => {
  it("compares semver versions including prereleases", () => {
    assert.equal(compareVersions("0.1.0", "0.1.0"), 0);
    assert.ok(compareVersions("0.1.0", "0.1.0-rc.10") > 0);
    assert.ok(compareVersions("0.1.0-rc.10", "0.1.0-rc.2") > 0);
    assert.ok(compareVersions("0.2.0-rc.1", "0.1.9") > 0);
  });

  it("parses release tags from GitHub tag URLs", () => {
    assert.equal(
      parseReleaseTagFromUrl("https://github.com/ZachMcM/tetherbox/releases/tag/v0.2.0"),
      "0.2.0",
    );
    assert.equal(
      parseReleaseTagFromUrl("https://github.com/ZachMcM/tetherbox/releases/tag/v0.2.0-rc.1"),
      "0.2.0-rc.1",
    );
    assert.throws(() => parseReleaseTagFromUrl("https://github.com/ZachMcM/tetherbox/releases"));
  });

  it("parses and verifies SHA256SUMS entries", () => {
    const data = Buffer.from("hello tetherbox");
    const hash = createHash("sha256").update(data).digest("hex");
    const sums = `${"0".repeat(64)}  other.tar.gz\n${hash}  ${cliArchiveName}\n`;

    assert.equal(parseSha256Sum(sums, cliArchiveName), hash);
    verifySha256(data, hash, cliArchiveName);
    assert.throws(() => verifySha256(Buffer.from("tampered"), hash, cliArchiveName));
    assert.throws(() => parseSha256Sum(sums, "missing.tar.gz"));
  });

  it("resolves stable, prerelease, and explicit versions", async () => {
    let apiRequests = 0;
    const { server, baseUrl } = await startServer((req, res) => {
      if (req.url === "/releases/latest") {
        res.statusCode = 302;
        res.setHeader("location", `${baseUrl}/releases/tag/v0.1.0`);
        res.end();

        return;
      }

      if (req.url?.startsWith("/api/releases")) {
        apiRequests += 1;
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify([
            { tag_name: "v0.2.0-rc.3", draft: true },
            { tag_name: "v0.2.0-rc.2", draft: false },
            { tag_name: "v0.1.0", draft: false },
          ]),
        );

        return;
      }

      res.statusCode = 404;
      res.end();
    });

    try {
      const releasesBaseUrl = `${baseUrl}/releases`;
      const releasesApiUrl = `${baseUrl}/api/releases`;

      assert.equal(
        await resolveTargetVersion({
          target: { kind: "stable" },
          releasesBaseUrl,
          releasesApiUrl,
        }),
        "0.1.0",
      );
      assert.equal(apiRequests, 0);

      assert.equal(
        await resolveTargetVersion({
          target: { kind: "prerelease" },
          releasesBaseUrl,
          releasesApiUrl,
        }),
        "0.2.0-rc.2",
      );
      assert.equal(apiRequests, 1);

      assert.equal(
        await resolveTargetVersion({
          target: { kind: "version", version: "v0.2.0-rc.2" },
          releasesBaseUrl,
          releasesApiUrl,
        }),
        "0.2.0-rc.2",
      );
    } finally {
      await stopServer(server);
    }
  });

  it("prefers a newer stable release even when prereleases are enabled", async () => {
    const { server, baseUrl } = await startServer((req, res) => {
      if (req.url === "/releases/latest") {
        res.statusCode = 302;
        res.setHeader("location", `${baseUrl}/releases/tag/v0.2.0`);
        res.end();

        return;
      }

      if (req.url?.startsWith("/api/releases")) {
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify([
            { tag_name: "v0.2.0-rc.2", draft: false },
            { tag_name: "v0.1.0", draft: false },
          ]),
        );

        return;
      }

      res.statusCode = 404;
      res.end();
    });

    try {
      assert.equal(
        await resolveTargetVersion({
          target: { kind: "prerelease" },
          releasesBaseUrl: `${baseUrl}/releases`,
          releasesApiUrl: `${baseUrl}/api/releases`,
        }),
        "0.2.0",
      );
    } finally {
      await stopServer(server);
    }
  });

  it("rejects prerelease tags when resolving stable releases", async () => {
    const { server, baseUrl } = await startServer((req, res) => {
      if (req.url === "/releases/latest") {
        res.statusCode = 302;
        res.setHeader("location", `${baseUrl}/releases/tag/v0.2.0-rc.1`);
        res.end();

        return;
      }

      res.statusCode = 404;
      res.end();
    });

    try {
      await assert.rejects(
        resolveTargetVersion({
          target: { kind: "stable" },
          releasesBaseUrl: `${baseUrl}/releases`,
          releasesApiUrl: `${baseUrl}/api/releases`,
        }),
        /Pass --prerelease/,
      );
    } finally {
      await stopServer(server);
    }
  });

  it("resolves prerelease builds when no stable release exists yet", async () => {
    const { server, baseUrl } = await startServer((req, res) => {
      if (req.url === "/releases/latest") {
        res.statusCode = 302;
        res.setHeader("location", `${baseUrl}/releases`);
        res.end();

        return;
      }

      if (req.url?.startsWith("/api/releases")) {
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify([
            { tag_name: "v0.1.0-rc.2", draft: false },
            { tag_name: "v0.1.0-rc.1", draft: false },
          ]),
        );

        return;
      }

      res.statusCode = 404;
      res.end();
    });

    try {
      const releasesBaseUrl = `${baseUrl}/releases`;
      const releasesApiUrl = `${baseUrl}/api/releases`;

      assert.equal(
        await resolveTargetVersion({
          target: { kind: "prerelease" },
          releasesBaseUrl,
          releasesApiUrl,
        }),
        "0.1.0-rc.2",
      );

      await assert.rejects(
        resolveTargetVersion({
          target: { kind: "stable" },
          releasesBaseUrl,
          releasesApiUrl,
        }),
      );
    } finally {
      await stopServer(server);
    }
  });

  it("surfaces errors when the prerelease API fails", async () => {
    const { server, baseUrl } = await startServer((req, res) => {
      if (req.url === "/releases/latest") {
        res.statusCode = 302;
        res.setHeader("location", `${baseUrl}/releases/tag/v0.1.0`);
        res.end();

        return;
      }

      if (req.url?.startsWith("/api/releases")) {
        res.statusCode = 403;
        res.end("rate limited");

        return;
      }

      res.statusCode = 404;
      res.end();
    });

    try {
      await assert.rejects(
        resolveTargetVersion({
          target: { kind: "prerelease" },
          releasesBaseUrl: `${baseUrl}/releases`,
          releasesApiUrl: `${baseUrl}/api/releases`,
        }),
        /HTTP 403/,
      );
    } finally {
      await stopServer(server);
    }
  });

  it("rejects combining --version and --prerelease on the update command", async () => {
    const program = new Command("tetherbox")
      .version("0.1.0")
      .enablePositionalOptions()
      .exitOverride();

    program.configureOutput({ writeErr: () => {}, writeOut: () => {} });
    registerUpdate(program);

    await assert.rejects(
      program.parseAsync(["update", "--version", "0.2.0-rc.1", "--prerelease"], { from: "user" }),
      /cannot be used with option '--prerelease'/,
    );
  });
});

describe("install.sh", () => {
  it("installs the latest release, verifies checksum, and forwards args", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "tetherbox-install-test-"));

    try {
      const stableTar = await createFakeCliTarball("0.3.0", workDir);
      const rcTar = await createFakeCliTarball("0.4.0-rc.1", workDir);
      const stableHash = createHash("sha256").update(stableTar).digest("hex");
      const rcHash = createHash("sha256").update(rcTar).digest("hex");

      const { server, baseUrl } = await startServer((req, res) => {
        if (req.url === "/releases/latest") {
          res.statusCode = 302;
          res.setHeader("location", `${baseUrl}/releases/tag/v0.3.0`);
          res.end();

          return;
        }

        if (req.url === "/releases/tag/v0.3.0") {
          res.statusCode = 200;
          res.end("ok");

          return;
        }

        if (req.url === `/releases/download/v0.3.0/${cliArchiveName}`) {
          res.end(stableTar);

          return;
        }

        if (req.url === "/releases/download/v0.3.0/SHA256SUMS") {
          res.end(`${stableHash}  ${cliArchiveName}\n`);

          return;
        }

        if (req.url === `/releases/download/v0.4.0-rc.1/${cliArchiveName}`) {
          res.end(rcTar);

          return;
        }

        if (req.url === "/releases/download/v0.4.0-rc.1/SHA256SUMS") {
          res.end(`${rcHash}  ${cliArchiveName}\n`);

          return;
        }

        if (req.url === `/releases/download/v0.4.0-bad/${cliArchiveName}`) {
          res.end(rcTar);

          return;
        }

        if (req.url === "/releases/download/v0.4.0-bad/SHA256SUMS") {
          res.end(`${"a".repeat(64)}  ${cliArchiveName}\n`);

          return;
        }

        res.statusCode = 404;
        res.end();
      });

      try {
        const installDir = join(workDir, "share");
        const binDir = join(workDir, "bin");
        const baseEnv = {
          ...process.env,
          TETHERBOX_INSTALL_DIR: installDir,
          TETHERBOX_BIN_DIR: binDir,
          TETHERBOX_RELEASE_BASE_URL: `${baseUrl}/releases`,
        };

        await execFileAsync("sh", [join(repoRoot, "install.sh")], {
          env: { ...baseEnv, TETHERBOX_NO_SETUP: "1" },
        });
        const stableVersion = await execFileAsync(join(binDir, "tetherbox"), ["--version"]);

        assert.equal(stableVersion.stdout.trim(), "0.3.0");

        const rcRun = await execFileAsync(
          "sh",
          [join(repoRoot, "install.sh"), "--yes", "homebox"],
          {
            env: { ...baseEnv, TETHERBOX_VERSION: "v0.4.0-rc.1" },
          },
        );

        assert.match(rcRun.stdout, /ARGS:install --yes homebox/);
        const rcVersion = await execFileAsync(join(binDir, "tetherbox"), ["--version"]);

        assert.equal(rcVersion.stdout.trim(), "0.4.0-rc.1");

        await assert.rejects(
          execFileAsync("sh", [join(repoRoot, "install.sh")], {
            env: { ...baseEnv, TETHERBOX_VERSION: "0.4.0-bad", TETHERBOX_NO_SETUP: "1" },
          }),
        );
      } finally {
        await stopServer(server);
      }
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});
