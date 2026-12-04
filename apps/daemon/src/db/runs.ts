import type { DatabaseSync } from "node:sqlite";
import {
  runRecordSchema,
  type RunId,
  type RunOutcome,
  type RunRecord,
  type SessionId,
} from "@tetherbox/core";
import { z } from "zod";

const runRowSchema = z.object({
  id: z.string(),
  session_id: z.string(),
  status: z.string(),
  final_text: z.string().nullable(),
  error_message: z.string().nullable(),
  requested_at: z.string(),
  started_at: z.string().nullable(),
  completed_at: z.string().nullable(),
});

function mapRunRow(raw: unknown): RunRecord {
  const row = runRowSchema.parse(raw);

  return runRecordSchema.parse({
    id: row.id,
    sessionId: row.session_id,
    status: row.status,
    finalText: row.final_text,
    errorMessage: row.error_message,
    requestedAt: row.requested_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  });
}

export class RunTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  failUnfinished(): void {
    this.#db
      .prepare(
        `UPDATE runs
         SET status = 'failed', error_message = 'Daemon restarted before this run finished.', completed_at = ?
         WHERE status IN ('queued', 'running')`,
      )
      .run(new Date().toISOString());
  }

  create(id: RunId, sessionId: SessionId): RunRecord {
    const requestedAt = new Date().toISOString();

    this.#db
      .prepare("INSERT INTO runs (id, session_id, status, requested_at) VALUES (?, ?, 'queued', ?)")
      .run(id, sessionId, requestedAt);

    return { id, sessionId, status: "queued", requestedAt };
  }

  markRunning(id: RunId): void {
    this.#db
      .prepare("UPDATE runs SET status = 'running', started_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
  }

  finish(id: RunId, outcome: RunOutcome): void {
    this.#db
      .prepare(
        `UPDATE runs SET status = ?, final_text = ?, error_message = ?, completed_at = ?
         WHERE id = ? AND status IN ('queued', 'running')`,
      )
      .run(
        outcome.status,
        outcome.status === "completed" ? outcome.finalText : null,
        outcome.status === "failed" ? outcome.errorMessage : null,
        new Date().toISOString(),
        id,
      );
  }

  get(id: RunId): RunRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM runs WHERE id = ?").get(id);

    return row === undefined ? undefined : mapRunRow(row);
  }

  listRecent(sessionId: SessionId, limit: number): RunRecord[] {
    return this.#db
      .prepare(
        "SELECT * FROM runs WHERE session_id = ? ORDER BY requested_at DESC, rowid DESC LIMIT ?",
      )
      .all(sessionId, limit)
      .map(mapRunRow);
  }
}
