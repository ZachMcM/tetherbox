import type { RunContext, RunFinishedOutcome, RunId, RunRecord } from "@tetherbox/core";
import type { SessionTable } from "../db/sessions.ts";
import type { SettledTurn, TurnRunner } from "./turns.ts";

function finishedOutcome(run: RunRecord): RunFinishedOutcome | undefined {
  switch (run.status) {
    case "completed":
      return { status: "completed", finalText: run.finalText };
    case "failed":
      return { status: "failed", errorMessage: run.errorMessage };
    case "aborted":
      return { status: "aborted" };
    case "queued":
    case "running":
      return undefined;
    default: {
      const exhaustive: never = run;

      return exhaustive;
    }
  }
}

/**
 * Wakes the session that delegated a run once that run settles. Watches live in memory because the
 * daemon fails every unfinished run on restart.
 */
export class RunNotifications {
  readonly #watchers = new Map<RunId, RunContext>();
  readonly #sessions: Pick<SessionTable, "get">;
  readonly #turns: () => Pick<TurnRunner, "enqueue">;

  constructor(deps: {
    sessions: Pick<SessionTable, "get">;
    turns: () => Pick<TurnRunner, "enqueue">;
  }) {
    this.#sessions = deps.sessions;
    this.#turns = deps.turns;
  }

  watch(runId: RunId, caller: RunContext): void {
    this.#watchers.set(runId, caller);
  }

  onTurnSettled({ botId, sessionId, run }: SettledTurn): void {
    const caller = this.#watchers.get(run.id);
    const outcome = finishedOutcome(run);

    if (caller === undefined || outcome === undefined) {
      return;
    }

    this.#watchers.delete(run.id);

    if (this.#sessions.get(caller.sessionId) === undefined) {
      return;
    }

    try {
      this.#turns().enqueue(
        caller.botId,
        {
          kind: "run_finished",
          botId,
          sessionId,
          sessionTitle: this.#sessions.get(sessionId)?.title ?? "Deleted session",
          runId: run.id,
          outcome,
        },
        { sessionId: caller.sessionId },
      );
    } catch (error) {
      console.error(`could not notify session ${caller.sessionId} about run ${run.id}`, error);
    }
  }
}
