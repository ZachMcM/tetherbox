import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  attachmentIdSchema,
  botIdSchema,
  sessionIdSchema,
  type TurnAttachment,
} from "@tetherbox/core";
import { Hono } from "hono";
import { openDaemonDb } from "../db/database.ts";
import { ContainedFileError, MAX_CONFIG_JSON_BYTES } from "../file-store.ts";
import { createSessionArtifactHandler } from "../servers/app/artifacts.ts";
import { readSessionAttachment, readSessionAttachmentBytes } from "../sessions/attachments.ts";
import { readSessionTranscript, sessionTranscriptPath } from "../sessions/transcript.ts";
import { BotRegistry, loadBot } from "./registry.ts";

async function withTempWorkspace(
  run: (dirs: {
    base: string;
    dataDir: string;
    botsDir: string;
    sessionsDir: string;
    outsideDir: string;
  }) => Promise<void>,
): Promise<void> {
  const base = await mkdtemp(join(tmpdir(), "tetherbox-safe-read-test-"));
  const dataDir = join(base, "data");
  const botsDir = join(base, "bots");
  const sessionsDir = join(base, "sessions");
  const outsideDir = join(base, "outside");

  await mkdir(dataDir, { recursive: true });
  await mkdir(botsDir, { recursive: true });
  await mkdir(sessionsDir, { recursive: true });
  await mkdir(outsideDir, { recursive: true });

  try {
    await run({ base, dataDir, botsDir, sessionsDir, outsideDir });
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

test("loadBot loads normal cron and webhook entries", async () => {
  await withTempWorkspace(async ({ botsDir }) => {
    const botId = botIdSchema.parse("work");
    const botDir = join(botsDir, botId);

    await mkdir(join(botDir, "cron"), { recursive: true });
    await mkdir(join(botDir, "webhooks"), { recursive: true });
    await writeFile(
      join(botDir, "cron", "morning.json"),
      JSON.stringify({ schedule: "0 9 * * *", prompt: "Good morning" }),
    );
    await writeFile(
      join(botDir, "webhooks", "deploy.json"),
      JSON.stringify({ prompt: "Handle deploy", verify: { kind: "public" } }),
    );

    const load = await loadBot(botId, botDir);

    assert.equal(load.kind, "loaded");
    assert.deepEqual(load.issues, []);
    assert.equal(load.bot.cron.size, 1);
    assert.equal(load.bot.webhooks.size, 1);
  });
});

test("loadBot rejects symlinks to outside files without echoing secret contents", async () => {
  await withTempWorkspace(async ({ botsDir, outsideDir }) => {
    const botId = botIdSchema.parse("work");
    const botDir = join(botsDir, botId);
    const cronDir = join(botDir, "cron");
    const secretFile = join(outsideDir, "app-token");

    await mkdir(cronDir, { recursive: true });
    await writeFile(secretFile, "tetherbox-secret-app-token-987654321");
    await symlink(secretFile, join(cronDir, "leak.json"));

    const load = await loadBot(botId, botDir);

    assert.equal(load.kind, "loaded");
    assert.equal(load.bot.cron.size, 0);
    assert.equal(load.issues.length, 1);
    assert.doesNotMatch(load.issues[0]!.message, /tetherbox-secret-app-token-987654321/);
    assert.match(load.issues[0]!.message, /without symlinks/);
  });
});

test("loadBot rejects a symlinked cron directory without listing outside files", async () => {
  await withTempWorkspace(async ({ botsDir, outsideDir }) => {
    const botId = botIdSchema.parse("work");
    const botDir = join(botsDir, botId);

    await mkdir(botDir, { recursive: true });
    await writeFile(join(outsideDir, "hidden-secret-name.json"), "secret-payload");
    await symlink(outsideDir, join(botDir, "cron"));

    const load = await loadBot(botId, botDir);

    assert.equal(load.kind, "loaded");
    assert.equal(load.bot.cron.size, 0);
    assert.equal(load.issues.length, 1);
    assert.doesNotMatch(load.issues[0]!.file, /hidden-secret-name/);
    assert.doesNotMatch(load.issues[0]!.message, /secret-payload/);
  });
});

test("loadBot rejects a symlink to a FIFO and an oversized entry file", async () => {
  await withTempWorkspace(async ({ botsDir, outsideDir }) => {
    const botId = botIdSchema.parse("work");
    const botDir = join(botsDir, botId);
    const cronDir = join(botDir, "cron");
    const webhooksDir = join(botDir, "webhooks");
    const fifo = join(outsideDir, "hook-pipe");

    await mkdir(cronDir, { recursive: true });
    await mkdir(webhooksDir, { recursive: true });
    execFileSync("mkfifo", [fifo]);
    await symlink(fifo, join(webhooksDir, "pipe.json"));
    await writeFile(
      join(cronDir, "huge.json"),
      JSON.stringify({
        schedule: "0 9 * * *",
        prompt: "x".repeat(MAX_CONFIG_JSON_BYTES + 1024),
      }),
    );

    const load = await loadBot(botId, botDir);

    assert.equal(load.kind, "loaded");
    assert.equal(load.bot.cron.size, 0);
    assert.equal(load.bot.webhooks.size, 0);
    assert.equal(load.issues.length, 2);
    assert.ok(load.issues.some((issue) => /exceeds maximum allowed size/.test(issue.message)));
    assert.ok(load.issues.some((issue) => /without symlinks/.test(issue.message)));
  });
});

test("readSessionTranscript rejects symlinks and FIFOs", async () => {
  await withTempWorkspace(async ({ sessionsDir, outsideDir }) => {
    const botId = botIdSchema.parse("work");
    const sessionId = sessionIdSchema.parse("00000000-0000-4000-8000-000000000001");
    const transcriptPath = sessionTranscriptPath(sessionsDir, botId, sessionId);
    const secretFile = join(outsideDir, "secret.jsonl");

    await mkdir(join(sessionsDir, botId), { recursive: true });
    await writeFile(secretFile, '{"type":"message"}\n');
    await symlink(secretFile, transcriptPath);

    await assert.rejects(
      () => readSessionTranscript(sessionsDir, botId, sessionId),
      (error: unknown) => error instanceof ContainedFileError && error.kind === "symlink",
    );

    await rm(transcriptPath);
    execFileSync("mkfifo", [transcriptPath]);

    await assert.rejects(
      () => readSessionTranscript(sessionsDir, botId, sessionId),
      (error: unknown) => error instanceof ContainedFileError && error.kind === "not-regular-file",
    );
  });
});

test("session attachment reader rejects symlinked metadata and FIFO payloads", async () => {
  await withTempWorkspace(async ({ sessionsDir, outsideDir }) => {
    const botId = botIdSchema.parse("work");
    const sessionId = sessionIdSchema.parse("00000000-0000-4000-8000-000000000002");
    const attachmentId = attachmentIdSchema.parse("00000000-0000-4000-8000-000000000003");
    const attachmentsDir = join(sessionsDir, botId, `${sessionId}.attachments`);
    const fileDir = join(attachmentsDir, attachmentId);
    const normalPath = join(fileDir, "note.txt");
    const metadataPath = join(attachmentsDir, `${attachmentId}.json`);
    const record: TurnAttachment = {
      id: attachmentId,
      name: "note.txt",
      mimeType: "text/plain",
      size: 5,
      path: normalPath,
    };

    await mkdir(fileDir, { recursive: true });
    await writeFile(normalPath, "hello");
    await writeFile(metadataPath, JSON.stringify(record));

    const loaded = await readSessionAttachment(sessionsDir, botId, sessionId, attachmentId);

    assert.ok(loaded !== undefined);
    assert.equal(
      (await readSessionAttachmentBytes(sessionsDir, botId, sessionId, loaded)).toString("utf8"),
      "hello",
    );

    // Replace payload with a FIFO
    await rm(normalPath);
    execFileSync("mkfifo", [normalPath]);

    assert.equal(
      await readSessionAttachment(sessionsDir, botId, sessionId, attachmentId),
      undefined,
    );
    await assert.rejects(
      () => readSessionAttachmentBytes(sessionsDir, botId, sessionId, loaded),
      (error: unknown) => error instanceof ContainedFileError && error.kind === "not-regular-file",
    );

    // Replace metadata with a symlink to outside file
    const outsideMeta = join(outsideDir, "meta.json");

    await writeFile(outsideMeta, JSON.stringify(record));
    await rm(metadataPath);
    await symlink(outsideMeta, metadataPath);

    assert.equal(
      await readSessionAttachment(sessionsDir, botId, sessionId, attachmentId),
      undefined,
    );
  });
});

test("artifact handler rejects symlinks to outside files and FIFOs", async () => {
  await withTempWorkspace(async ({ dataDir, botsDir, outsideDir }) => {
    const botId = botIdSchema.parse("work");
    const botDir = join(botsDir, botId);
    const artifactsDir = join(botDir, "artifacts");

    await mkdir(artifactsDir, { recursive: true });
    await writeFile(join(artifactsDir, "ok.html"), "<p>safe artifact</p>");

    const secretFile = join(outsideDir, "secret.html");

    await writeFile(secretFile, "top-secret-artifact");
    await symlink(secretFile, join(artifactsDir, "leak.html"));

    const fifo = join(outsideDir, "art-pipe");

    execFileSync("mkfifo", [fifo]);
    await symlink(fifo, join(artifactsDir, "pipe-link.html"));
    execFileSync("mkfifo", [join(artifactsDir, "direct-pipe.html")]);

    const db = openDaemonDb(dataDir);

    try {
      db.bots.upsert(botId, { name: "Work" });

      const session = db.sessions.create({
        id: sessionIdSchema.parse("00000000-0000-4000-8000-000000000004"),
        botId,
        title: "Test",
        triggerKind: "user",
        model: null,
      });
      const registry = new BotRegistry(botsDir);

      await registry.loadAll();

      const app = new Hono();

      app.get(
        "/api/sessions/:sessionId/artifact",
        createSessionArtifactHandler({ sessions: db.sessions, registry }),
      );

      const okRes = await app.request(
        `/api/sessions/${session.id}/artifact?path=artifacts/ok.html`,
      );

      assert.equal(okRes.status, 200);
      assert.equal(await okRes.text(), "<p>safe artifact</p>");

      const leakRes = await app.request(
        `/api/sessions/${session.id}/artifact?path=artifacts/leak.html`,
      );

      assert.equal(leakRes.status, 403);
      assert.doesNotMatch(await leakRes.text(), /top-secret-artifact/);

      const pipeLinkRes = await app.request(
        `/api/sessions/${session.id}/artifact?path=artifacts/pipe-link.html`,
      );

      assert.equal(pipeLinkRes.status, 403);

      const directPipeRes = await app.request(
        `/api/sessions/${session.id}/artifact?path=artifacts/direct-pipe.html`,
      );

      assert.equal(directPipeRes.status, 400);

      // Replace the bot directory itself with a symlink to an outside directory
      await mkdir(join(outsideDir, "artifacts"), { recursive: true });
      await writeFile(join(outsideDir, "artifacts", "swapped.html"), "swapped-bot-secret");
      await rm(botDir, { recursive: true, force: true });
      await symlink(outsideDir, botDir);

      const swappedRes = await app.request(
        `/api/sessions/${session.id}/artifact?path=artifacts/swapped.html`,
      );

      assert.equal(swappedRes.status, 403);
      assert.doesNotMatch(await swappedRes.text(), /swapped-bot-secret/);

      const swappedLoad = await loadBot(botId, botDir);

      assert.equal(swappedLoad.kind, "invalid");
    } finally {
      db.close();
    }
  });
});
