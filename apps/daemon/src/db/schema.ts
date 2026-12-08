import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";

const userVersionRowSchema = z.object({ user_version: z.number().int() });

const PROFILE_INTEGRATIONS = `
  CREATE TABLE profile_integrations (
    profile_id TEXT NOT NULL REFERENCES profiles(profile_id) ON DELETE CASCADE,
    integration_key TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    PRIMARY KEY (profile_id, integration_key)
  );
`;

const RENAME_PROFILES_TO_BOTS = `
  ALTER TABLE profiles RENAME TO bots;
  ALTER TABLE bots RENAME COLUMN profile_id TO bot_id;
  ALTER TABLE profile_integrations RENAME TO bot_integrations;
  ALTER TABLE bot_integrations RENAME COLUMN profile_id TO bot_id;
  ALTER TABLE sessions RENAME COLUMN profile_id TO bot_id;
  ALTER TABLE poll_jobs RENAME COLUMN profile_id TO bot_id;
  ALTER TABLE reminders RENAME COLUMN profile_id TO bot_id;
  DROP INDEX idx_sessions_profile_updated;
  CREATE INDEX idx_sessions_bot_updated ON sessions (bot_id, updated_at DESC);
  UPDATE app_settings SET key = 'telemetry_bot_salt' WHERE key = 'telemetry_profile_salt';
`;

const BOT_INTEGRATIONS = `
  CREATE TABLE bot_integrations (
    bot_id TEXT NOT NULL REFERENCES bots(bot_id) ON DELETE CASCADE,
    integration_key TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    PRIMARY KEY (bot_id, integration_key)
  );
`;

const RUNS_V6 = `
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
  CREATE INDEX idx_runs_session_requested ON runs (session_id, requested_at DESC);
`;

const RUNS = `
  CREATE TABLE runs (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    final_text TEXT,
    error_message TEXT,
    error_json TEXT,
    requested_at TEXT NOT NULL,
    started_at TEXT,
    completed_at TEXT
  );
  CREATE INDEX idx_runs_session_requested ON runs (session_id, requested_at DESC);
`;

const CHANNELS = `
  CREATE TABLE channels (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    name TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    account TEXT,
    allowed_peers_json TEXT NOT NULL,
    inbox_reset_hours INTEGER NOT NULL,
    enabled INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE channel_inboxes (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    peer_id TEXT NOT NULL,
    peer_name TEXT,
    session_id TEXT NOT NULL,
    last_message_at TEXT NOT NULL,
    PRIMARY KEY (channel_id, peer_id)
  );
  CREATE INDEX idx_channel_inboxes_session ON channel_inboxes (session_id);
`;

const MCP_SERVER_POLICIES = `
  CREATE TABLE mcp_server_policies (
    server_name TEXT PRIMARY KEY,
    elicitation_policy TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

const SCHEMA = `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    title TEXT NOT NULL,
    trigger_kind TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_read_at TEXT,
    unread_alert INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    error_json TEXT,
    model_json TEXT,
    leaf_json TEXT,
    archived_at TEXT
  );
  CREATE INDEX idx_sessions_bot_updated ON sessions (bot_id, updated_at DESC);

  CREATE TABLE poll_jobs (
    bot_id TEXT NOT NULL,
    name TEXT NOT NULL,
    session_id TEXT NOT NULL,
    job_json TEXT NOT NULL,
    registered_at TEXT NOT NULL,
    PRIMARY KEY (bot_id, name)
  );
  CREATE INDEX idx_poll_jobs_session ON poll_jobs (session_id);

  CREATE TABLE reminders (
    bot_id TEXT NOT NULL,
    name TEXT NOT NULL,
    session_id TEXT NOT NULL,
    fire_at TEXT NOT NULL,
    prompt TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (bot_id, name)
  );
  CREATE INDEX idx_reminders_session ON reminders (session_id);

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

  CREATE TABLE bots (
    bot_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    buddy_json TEXT NOT NULL,
    model_json TEXT,
    updated_at TEXT NOT NULL
  );
  ${BOT_INTEGRATIONS}
  ${RUNS}
  ${CHANNELS}
  ${MCP_SERVER_POLICIES}
`;

const MIGRATIONS: readonly string[] = [
  SCHEMA,
  `
    INSERT INTO app_settings (key, value_json, updated_at)
      SELECT 'onboarding', '{"step":"completed"}', updated_at FROM app_settings
      WHERE key = 'onboarding_completed' AND value_json = 'true';
    DELETE FROM app_settings WHERE key = 'onboarding_completed';
  `,
  PROFILE_INTEGRATIONS,
  "ALTER TABLE profiles ADD COLUMN description TEXT NOT NULL DEFAULT '';",
  "UPDATE sessions SET trigger_kind = 'user' WHERE trigger_kind IN ('poll', 'reminder');",
  RUNS_V6,
  RENAME_PROFILES_TO_BOTS,
  "UPDATE sessions SET trigger_kind = 'user' WHERE trigger_kind = 'welcome';",
  `
    ALTER TABLE runs ADD COLUMN error_json TEXT;
    ALTER TABLE sessions ADD COLUMN error_json TEXT;
  `,
  CHANNELS,
  MCP_SERVER_POLICIES,
];

/** Keep `SCHEMA` as the full current schema and append each later change to `MIGRATIONS`. A new database runs only `SCHEMA`. */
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
