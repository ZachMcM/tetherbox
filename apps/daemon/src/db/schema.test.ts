import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  botIdSchema,
  defaultBuddy,
  entryNameSchema,
  runIdSchema,
  sessionIdSchema,
} from "@tetherbox/core";
import { openDaemonDb } from "./database.ts";

const PROFILES_SCHEMA_V6 = `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    title TEXT NOT NULL,
    trigger_kind TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_read_at TEXT,
    unread_alert INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    model_json TEXT,
    leaf_json TEXT,
    archived_at TEXT
  );
  CREATE INDEX idx_sessions_profile_updated ON sessions (profile_id, updated_at DESC);

  CREATE TABLE poll_jobs (
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    session_id TEXT NOT NULL,
    job_json TEXT NOT NULL,
    registered_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, name)
  );

  CREATE TABLE reminders (
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    session_id TEXT NOT NULL,
    fire_at TEXT NOT NULL,
    prompt TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, name)
  );

  CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE profiles (
    profile_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    buddy_json TEXT NOT NULL,
    model_json TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE profile_integrations (
    profile_id TEXT NOT NULL REFERENCES profiles(profile_id) ON DELETE CASCADE,
    integration_key TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    PRIMARY KEY (profile_id, integration_key)
  );

  CREATE TABLE runs (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    final_text TEXT,
    error_message TEXT,
    requested_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
  );

  INSERT INTO profiles (profile_id, name, buddy_json, updated_at)
    VALUES ('work', 'Work', '${JSON.stringify(defaultBuddy("work"))}', '2026-12-01T00:00:00.000Z');
  INSERT INTO profile_integrations VALUES ('work', 'skill/gh', 1);
  INSERT INTO sessions (id, profile_id, title, trigger_kind, status, created_at, updated_at)
    VALUES ('2b5c3c8e-6f0e-4a8b-9a51-0c3d6f7e8a90', 'work', 'Hello', 'user', 'idle', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
  INSERT INTO app_settings VALUES ('telemetry_profile_salt', '"7d1f0c2a-3b4e-4f5a-8b6c-9d0e1f2a3b4c"', '2026-12-01T00:00:00.000Z');

  PRAGMA user_version = 6;
`;

test("migrates a profiles database to bots", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "tetherbox-schema-"));

  try {
    const legacy = new DatabaseSync(join(dataDir, "tetherbox.db"));

    legacy.exec(PROFILES_SCHEMA_V6);
    legacy.close();

    const db = openDaemonDb(dataDir);
    const work = botIdSchema.parse("work");

    assert.equal(db.bots.get(work).name, "Work");
    assert.deepEqual([...db.botIntegrations.enabledKeys(work)], ["skill/gh"]);
    assert.deepEqual(
      db.sessions.list(work).map((session) => session.id),
      ["2b5c3c8e-6f0e-4a8b-9a51-0c3d6f7e8a90"],
    );
    assert.equal(
      db.settings.getOrCreateTelemetryIds().botSalt,
      "7d1f0c2a-3b4e-4f5a-8b6c-9d0e1f2a3b4c",
    );

    db.bots.delete("work");
    assert.equal(db.botIntegrations.enabledKeys(work).size, 0);

    db.close();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("migrates legacy welcome sessions to user", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "tetherbox-schema-"));

  try {
    const legacy = new DatabaseSync(join(dataDir, "tetherbox.db"));

    legacy.exec(PROFILES_SCHEMA_V6);
    legacy.exec(`
      INSERT INTO sessions (id, profile_id, title, trigger_kind, status, created_at, updated_at)
        VALUES ('3c6d4d9f-701f-4b9c-8b62-1d4e7f8a9b01', 'work', 'Getting started', 'welcome', 'idle', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
    `);
    legacy.close();

    const db = openDaemonDb(dataDir);
    const sessions = db.sessions.list(botIdSchema.parse("work"));
    const migrated = sessions.find(
      (session) => session.id === "3c6d4d9f-701f-4b9c-8b62-1d4e7f8a9b01",
    );

    assert.ok(migrated !== undefined);
    assert.equal(migrated.triggerKind, "user");
    assert.equal(migrated.error, null);

    const updated = db.sessions.updateStatus(migrated.id, {
      status: "error",
      errorMessage: "Your Anthropic login expired. Reconnect it in Settings > Models & Providers.",
      error: { kind: "provider_auth_expired", provider: "anthropic" },
    });

    assert.deepEqual(updated?.error, { kind: "provider_auth_expired", provider: "anthropic" });
    assert.deepEqual(db.sessions.get(migrated.id)?.error, {
      kind: "provider_auth_expired",
      provider: "anthropic",
    });

    db.close();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("migrates a v5 database without a runs table to the latest schema", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "tetherbox-schema-v5-"));

  try {
    const legacy = new DatabaseSync(join(dataDir, "tetherbox.db"));

    legacy.exec(`
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        profile_id TEXT NOT NULL,
        title TEXT NOT NULL,
        trigger_kind TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_read_at TEXT,
        unread_alert INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        model_json TEXT,
        leaf_json TEXT,
        archived_at TEXT
      );
      CREATE INDEX idx_sessions_profile_updated ON sessions (profile_id, updated_at DESC);

      CREATE TABLE poll_jobs (
        profile_id TEXT NOT NULL,
        name TEXT NOT NULL,
        session_id TEXT NOT NULL,
        job_json TEXT NOT NULL,
        registered_at TEXT NOT NULL,
        PRIMARY KEY (profile_id, name)
      );

      CREATE TABLE reminders (
        profile_id TEXT NOT NULL,
        name TEXT NOT NULL,
        session_id TEXT NOT NULL,
        fire_at TEXT NOT NULL,
        prompt TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (profile_id, name)
      );

      CREATE TABLE app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE profiles (
        profile_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        buddy_json TEXT NOT NULL,
        model_json TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE profile_integrations (
        profile_id TEXT NOT NULL REFERENCES profiles(profile_id) ON DELETE CASCADE,
        integration_key TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        PRIMARY KEY (profile_id, integration_key)
      );

      INSERT INTO profiles (profile_id, name, buddy_json, updated_at)
        VALUES ('work', 'Work', '${JSON.stringify(defaultBuddy("work"))}', '2026-12-01T00:00:00.000Z');
      INSERT INTO sessions (id, profile_id, title, trigger_kind, status, created_at, updated_at)
        VALUES ('2b5c3c8e-6f0e-4a8b-9a51-0c3d6f7e8a90', 'work', 'Hello', 'user', 'idle', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');

      PRAGMA user_version = 5;
    `);
    legacy.close();

    const db = openDaemonDb(dataDir);
    const sessionId = sessionIdSchema.parse("2b5c3c8e-6f0e-4a8b-9a51-0c3d6f7e8a90");
    const runId = runIdSchema.parse("4d7e5e0a-8120-4cad-9c73-2e5f809b0c12");

    db.runs.create(runId, sessionId);
    db.runs.finish(runId, {
      status: "failed",
      errorMessage:
        "This turn timed out before finishing. Try breaking the task into smaller steps.",
      error: { kind: "turn_timed_out" },
    });

    const finished = db.runs.get(runId);

    assert.equal(finished?.status, "failed");
    assert.deepEqual(finished.error, { kind: "turn_timed_out" });

    const gmail = entryNameSchema.parse("gmail");

    assert.equal(db.mcpPolicies.get(gmail), "ask");
    db.mcpPolicies.set(gmail, "always_allow");
    assert.equal(db.mcpPolicies.get(gmail), "always_allow");

    db.close();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
