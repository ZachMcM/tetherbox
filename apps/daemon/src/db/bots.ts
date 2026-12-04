import type { DatabaseSync } from "node:sqlite";
import {
  buddySchema,
  defaultBuddy,
  modelSelectionSchema,
  type BotId,
  type BotRecord,
} from "@tetherbox/core";
import { z } from "zod";
import { parseJsonColumn } from "./json-column.ts";

const botRowSchema = z.object({
  bot_id: z.string(),
  name: z.string(),
  description: z.string(),
  buddy_json: z.string(),
  model_json: z.string().nullable(),
});

type BotRow = z.infer<typeof botRowSchema>;

function toRecord(row: BotRow): BotRecord {
  return {
    name: row.name,
    description: row.description,
    buddy: parseJsonColumn({
      column: "bots.buddy_json",
      schema: buddySchema,
      raw: row.buddy_json,
      fallback: defaultBuddy(row.bot_id),
    }),
    model: parseJsonColumn({
      column: "bots.model_json",
      schema: modelSelectionSchema.nullable(),
      raw: row.model_json,
      fallback: null,
    }),
  };
}

export class BotTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  find(id: BotId): BotRecord | undefined {
    const raw = this.#db
      .prepare(
        "SELECT bot_id, name, description, buddy_json, model_json FROM bots WHERE bot_id = ?",
      )
      .get(id);

    return raw === undefined ? undefined : toRecord(botRowSchema.parse(raw));
  }

  get(id: BotId): BotRecord {
    return this.find(id) ?? { name: id, description: "", buddy: defaultBuddy(id), model: null };
  }

  ids(): string[] {
    return this.#db
      .prepare("SELECT bot_id FROM bots")
      .all()
      .map((raw) => z.object({ bot_id: z.string() }).parse(raw).bot_id);
  }

  upsert(id: BotId, patch: Partial<BotRecord>): void {
    const next = { ...this.get(id), ...patch };

    this.#db
      .prepare(
        `INSERT INTO bots (bot_id, name, description, buddy_json, model_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (bot_id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           buddy_json = excluded.buddy_json,
           model_json = excluded.model_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        id,
        next.name,
        next.description,
        JSON.stringify(next.buddy),
        next.model === null ? null : JSON.stringify(next.model),
        new Date().toISOString(),
      );
  }

  delete(id: string): void {
    this.#db.prepare("DELETE FROM bots WHERE bot_id = ?").run(id);
  }
}
