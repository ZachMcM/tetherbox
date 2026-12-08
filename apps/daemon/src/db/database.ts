import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ChannelTable } from "./channels.ts";
import { FavoriteModelTable } from "./favorite-models.ts";
import { McpPolicyTable } from "./mcp-policies.ts";
import { PollJobTable } from "./poll-jobs.ts";
import { BotIntegrationTable } from "./bot-integrations.ts";
import { BotTable } from "./bots.ts";
import { ReminderTable } from "./reminders.ts";
import { RunTable } from "./runs.ts";
import { migrateSchema } from "./schema.ts";
import { SessionTable } from "./sessions.ts";
import { AppSettingsTable } from "./settings.ts";

export interface DaemonDb {
  readonly sessions: SessionTable;
  readonly runs: RunTable;
  readonly pollJobs: PollJobTable;
  readonly reminders: ReminderTable;
  readonly settings: AppSettingsTable;
  readonly favoriteModels: FavoriteModelTable;
  readonly botIntegrations: BotIntegrationTable;
  readonly mcpPolicies: McpPolicyTable;
  readonly bots: BotTable;
  readonly channels: ChannelTable;
  close(): void;
}

export function openDaemonDb(dataDir: string): DaemonDb {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });

  const dbPath = join(dataDir, "tetherbox.db");
  const db = new DatabaseSync(dbPath);

  chmodSync(dbPath, 0o600);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrateSchema(db);

  return {
    sessions: new SessionTable(db),
    runs: new RunTable(db),
    pollJobs: new PollJobTable(db),
    reminders: new ReminderTable(db),
    settings: new AppSettingsTable(db),
    favoriteModels: new FavoriteModelTable(db),
    botIntegrations: new BotIntegrationTable(db),
    mcpPolicies: new McpPolicyTable(db),
    bots: new BotTable(db),
    channels: new ChannelTable(db),
    close: () => db.close(),
  };
}
