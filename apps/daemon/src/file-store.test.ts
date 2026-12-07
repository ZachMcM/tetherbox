import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assertContainedDirectory,
  ContainedFileError,
  isMissing,
  readContainedDirectory,
  readContainedFile,
  readContainedJson,
} from "./file-store.ts";

async function withTempDirs(
  run: (dirs: { root: string; outside: string }) => Promise<void>,
): Promise<void> {
  const base = await mkdtemp(join(tmpdir(), "tetherbox-file-store-test-"));
  const root = join(base, "root");
  const outside = join(base, "outside");

  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });

  try {
    await run({ root, outside });
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

test("readContainedFile reads normal files up to maxBytes", async () => {
  await withTempDirs(async ({ root }) => {
    const filePath = join(root, "normal.json");
    const payload = JSON.stringify({ hello: "world" });

    await writeFile(filePath, payload);

    const bytes = await readContainedFile(root, filePath, { maxBytes: payload.length });

    assert.equal(bytes.toString("utf8"), payload);
    assert.deepEqual(await readContainedJson(root, filePath), { hello: "world" });
  });
});

test("readContainedFile rejects symlinks pointing outside the directory", async () => {
  await withTempDirs(async ({ root, outside }) => {
    const secret = join(outside, "app-token");
    const link = join(root, "leak.json");

    await writeFile(secret, "super-secret-token-value");
    await symlink(secret, link);

    await assert.rejects(
      () => readContainedJson(root, link),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "symlink");
        assert.doesNotMatch(error.message, /super-secret-token-value/);

        return true;
      },
    );
  });
});

test("readContainedFile rejects files reached through a symlinked parent directory", async () => {
  await withTempDirs(async ({ root, outside }) => {
    const secret = join(outside, "token.json");
    const linkedDir = join(root, "nested");

    await writeFile(secret, "not-json-secret-content");
    await symlink(outside, linkedDir);

    await assert.rejects(
      () => readContainedJson(root, join(linkedDir, "token.json")),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "symlink");
        assert.doesNotMatch(error.message, /not-json-secret-content/);

        return true;
      },
    );
  });
});

test("readContainedFile rejects a symlink to a FIFO without blocking", async () => {
  await withTempDirs(async ({ root, outside }) => {
    const fifo = join(outside, "pipe");
    const link = join(root, "pipe.json");

    execFileSync("mkfifo", [fifo]);
    await symlink(fifo, link);

    await assert.rejects(
      () => readContainedJson(root, link),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "symlink");

        return true;
      },
    );
  });
});

test("readContainedFile rejects a direct FIFO without blocking", async () => {
  await withTempDirs(async ({ root }) => {
    const fifo = join(root, "direct.json");

    execFileSync("mkfifo", [fifo]);

    await assert.rejects(
      () => readContainedJson(root, fifo),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "not-regular-file");

        return true;
      },
    );
  });
});

test("readContainedFile rejects oversized files", async () => {
  await withTempDirs(async ({ root }) => {
    const filePath = join(root, "huge.txt");

    await writeFile(filePath, "a".repeat(129));

    await assert.rejects(
      () => readContainedFile(root, filePath, { maxBytes: 128 }),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "too-large");

        return true;
      },
    );
  });
});

test("readContainedFile rejects path traversal and preserves ENOENT for missing files", async () => {
  await withTempDirs(async ({ root, outside }) => {
    const outsideFile = join(outside, "other.json");

    await writeFile(outsideFile, "{}");

    await assert.rejects(
      () => readContainedFile(root, outsideFile, { maxBytes: 1024 }),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "escapes-root");

        return true;
      },
    );

    await assert.rejects(
      () => readContainedFile(root, join(root, "missing.json"), { maxBytes: 1024 }),
      (error: unknown) => isMissing(error),
    );
  });
});

test("assertContainedDirectory and readContainedDirectory reject symlinked subdirectories", async () => {
  await withTempDirs(async ({ root, outside }) => {
    const linked = join(root, "cron");

    await writeFile(join(outside, "secret.json"), "{}");
    await symlink(outside, linked);

    await assert.rejects(
      () => assertContainedDirectory(root, linked),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "symlink");

        return true;
      },
    );

    await assert.rejects(
      () => readContainedDirectory(root, linked),
      (error: unknown) => {
        assert.ok(error instanceof ContainedFileError);
        assert.equal(error.kind, "symlink");

        return true;
      },
    );
  });
});

test("readContainedDirectory enforces maxEntries cap", async () => {
  await withTempDirs(async ({ root }) => {
    const sub = join(root, "many");

    await mkdir(sub, { recursive: true });
    await writeFile(join(sub, "a.json"), "{}");
    await writeFile(join(sub, "b.json"), "{}");
    await writeFile(join(sub, "c.json"), "{}");

    assert.equal((await readContainedDirectory(root, sub, { maxEntries: 3 })).length, 3);

    await assert.rejects(
      () => readContainedDirectory(root, sub, { maxEntries: 2 }),
      (error: unknown) => error instanceof ContainedFileError && error.kind === "too-large",
    );
  });
});
