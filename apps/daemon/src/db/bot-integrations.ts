import type { DatabaseSync } from "node:sqlite";
import {
  integrationKey,
  integrationRefSchema,
  botIdSchema,
  type IntegrationKey,
  type IntegrationRef,
  type BotId,
} from "@tetherbox/core";
import { z } from "zod";

const keyRow = z.object({ integration_key: z.string() }).transform(({ integration_key }) => {
  const [kind, name] = integration_key.split("/");

  return integrationRefSchema.parse(kind === "mcp" ? { kind, name } : { kind, id: name });
});
const botRow = z.object({ bot_id: botIdSchema });

export class BotIntegrationTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  reconcile(key: IntegrationKey, origin?: BotId): void {
    const existing = this.#db
      .prepare("SELECT 1 FROM bot_integrations WHERE integration_key = ? LIMIT 1")
      .get(key);
    const onlyOrigin = existing === undefined ? origin : undefined;

    this.#db
      .prepare(
        `INSERT INTO bot_integrations (bot_id, integration_key, enabled)
       SELECT bot_id, ?, CASE WHEN ? IS NULL OR bot_id = ? THEN 1 ELSE 0 END FROM bots
       WHERE true
       ON CONFLICT (bot_id, integration_key) DO NOTHING`,
      )
      .run(key, onlyOrigin ?? null, onlyOrigin ?? null);
  }

  refs(): IntegrationRef[] {
    return this.#db
      .prepare("SELECT DISTINCT integration_key FROM bot_integrations")
      .all()
      .map((row) => keyRow.parse(row));
  }

  enabledKeys(bot: BotId): Set<IntegrationKey> {
    const rows = this.#db
      .prepare("SELECT integration_key FROM bot_integrations WHERE bot_id = ? AND enabled = 1")
      .all(bot);

    return new Set(rows.map((row) => integrationKey(keyRow.parse(row))));
  }

  setInitialEnablement(key: IntegrationKey, onlyBot?: BotId): void {
    this.#db
      .prepare(
        `INSERT INTO bot_integrations (bot_id, integration_key, enabled)
       SELECT bot_id, ?, CASE WHEN ? IS NULL OR bot_id = ? THEN 1 ELSE 0 END FROM bots
       WHERE true
       ON CONFLICT (bot_id, integration_key) DO UPDATE SET enabled = excluded.enabled`,
      )
      .run(key, onlyBot ?? null, onlyBot ?? null);
  }

  enabledBots(key: IntegrationKey): BotId[] {
    return this.#db
      .prepare(
        "SELECT bot_id FROM bot_integrations WHERE integration_key = ? AND enabled = 1 ORDER BY bot_id",
      )
      .all(key)
      .map((row) => botRow.parse(row).bot_id);
  }

  set(bot: BotId, key: IntegrationKey, enabled: boolean): void {
    this.#db
      .prepare(
        `INSERT INTO bot_integrations (bot_id, integration_key, enabled) VALUES (?, ?, ?)
       ON CONFLICT (bot_id, integration_key) DO UPDATE SET enabled = excluded.enabled`,
      )
      .run(bot, key, Number(enabled));
  }

  remove(key: IntegrationKey): void {
    this.#db.prepare("DELETE FROM bot_integrations WHERE integration_key = ?").run(key);
  }
}
