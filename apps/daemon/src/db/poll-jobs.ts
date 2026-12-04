import type { DatabaseSync } from "node:sqlite";
import {
  botIdSchema,
  registeredPollJobSchema,
  type EntryName,
  type BotId,
  type RegisteredPollJob,
} from "@tetherbox/core";
import { z } from "zod";

const pollJobRowSchema = z.object({
  bot_id: z.string(),
  name: z.string(),
  session_id: z.string(),
  job_json: z.string(),
  registered_at: z.string(),
});

function mapPollJobRow(raw: unknown): { botId: BotId; job: RegisteredPollJob } {
  const row = pollJobRowSchema.parse(raw);

  return {
    botId: botIdSchema.parse(row.bot_id),
    job: registeredPollJobSchema.parse({
      name: row.name,
      job: JSON.parse(row.job_json),
      registeredAt: row.registered_at,
      sessionId: row.session_id,
    }),
  };
}

export class PollJobTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  listAll(): { botId: BotId; job: RegisteredPollJob }[] {
    return this.#db.prepare("SELECT * FROM poll_jobs").all().map(mapPollJobRow);
  }

  count(): number {
    return z
      .object({ count: z.number() })
      .parse(this.#db.prepare("SELECT COUNT(*) AS count FROM poll_jobs").get()).count;
  }

  upsert(botId: BotId, job: RegisteredPollJob): void {
    this.#db
      .prepare(
        `INSERT INTO poll_jobs (bot_id, name, session_id, job_json, registered_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (bot_id, name) DO UPDATE SET
           session_id = excluded.session_id,
           job_json = excluded.job_json,
           registered_at = excluded.registered_at`,
      )
      .run(botId, job.name, job.sessionId, JSON.stringify(job.job), job.registeredAt);
  }

  delete(botId: BotId, name: EntryName): boolean {
    const result = this.#db
      .prepare("DELETE FROM poll_jobs WHERE bot_id = ? AND name = ?")
      .run(botId, name);

    return Number(result.changes) > 0;
  }
}
