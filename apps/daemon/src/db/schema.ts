import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const userVersionRowSchema = z.object({ user_version: z.number().int() });

const SCHEMA = `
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
  CREATE INDEX idx_poll_jobs_session ON poll_jobs (session_id);

  CREATE TABLE reminders (
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    session_id TEXT NOT NULL,
    fire_at TEXT NOT NULL,
    prompt TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, name)
  );
  CREATE INDEX idx_reminders_session ON reminders (session_id);

  CREATE TABLE push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE favorite_models (
    provider TEXT NOT NULL,
    auth TEXT NOT NULL,
    model_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (provider, auth, model_id)
  );

  CREATE TABLE profiles (
    profile_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    buddy_json TEXT NOT NULL,
    model_json TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE integration_copies (
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    source_profile_id TEXT NOT NULL,
    source_hash TEXT NOT NULL,
    copied_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, kind, name)
  );
`;

const MIGRATIONS: readonly string[] = [SCHEMA, "ALTER TABLE sessions ADD COLUMN archived_at TEXT;"];

/** `SCHEMA` already includes every later migration, so a new database runs only `SCHEMA`. */
export function migrateSchema(db: DatabaseSync): void {
  const { user_version: version } = userVersionRowSchema.parse(
    db.prepare("PRAGMA user_version").get(),
  );

  if (version >= MIGRATIONS.length) {
    return;
  }

  const pending = version === 0 ? [SCHEMA] : MIGRATIONS.slice(version);

  db.exec("BEGIN");

  try {
    for (const statement of pending) {
      db.exec(statement);
    }

    db.exec(`PRAGMA user_version = ${MIGRATIONS.length};`);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
