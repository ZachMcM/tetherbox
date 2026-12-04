import type { DatabaseSync } from "node:sqlite";
import {
  botIdSchema,
  scheduledReminderSchema,
  type EntryName,
  type BotId,
  type ScheduledReminder,
} from "@tetherbox/core";
import { z } from "zod";

const reminderRowSchema = z.object({
  bot_id: z.string(),
  name: z.string(),
  session_id: z.string(),
  fire_at: z.string(),
  prompt: z.string(),
  created_at: z.string(),
});

function mapReminderRow(raw: unknown): { botId: BotId; reminder: ScheduledReminder } {
  const row = reminderRowSchema.parse(raw);

  return {
    botId: botIdSchema.parse(row.bot_id),
    reminder: scheduledReminderSchema.parse({
      name: row.name,
      fireAt: row.fire_at,
      prompt: row.prompt,
      createdAt: row.created_at,
      sessionId: row.session_id,
    }),
  };
}

export class ReminderTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  listAll(): { botId: BotId; reminder: ScheduledReminder }[] {
    return this.#db
      .prepare("SELECT * FROM reminders ORDER BY fire_at ASC")
      .all()
      .map(mapReminderRow);
  }

  count(): number {
    return z
      .object({ count: z.number() })
      .parse(this.#db.prepare("SELECT COUNT(*) AS count FROM reminders").get()).count;
  }

  upsert(botId: BotId, reminder: ScheduledReminder): void {
    this.#db
      .prepare(
        `INSERT INTO reminders (bot_id, name, session_id, fire_at, prompt, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (bot_id, name) DO UPDATE SET
           session_id = excluded.session_id,
           fire_at = excluded.fire_at,
           prompt = excluded.prompt,
           created_at = excluded.created_at`,
      )
      .run(
        botId,
        reminder.name,
        reminder.sessionId,
        reminder.fireAt,
        reminder.prompt,
        reminder.createdAt,
      );
  }

  delete(botId: BotId, name: EntryName): boolean {
    const result = this.#db
      .prepare("DELETE FROM reminders WHERE bot_id = ? AND name = ?")
      .run(botId, name);

    return Number(result.changes) > 0;
  }
}
