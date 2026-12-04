import type {
  EntryName,
  PollOutcomeStatus,
  BotId,
  RegisteredPollJob,
  RegisterPollJobInput,
  SessionId,
} from "@tetherbox/core";
import type { AgentProcessRunner, CaptureResult } from "../clis/agent-process.ts";
import type { PollJobTable } from "../db/poll-jobs.ts";

const CHECK_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_CHARS = 8_000;

export type PollOutcome = { status: PollOutcomeStatus; output: string };
export type PollFire = (botId: BotId, job: RegisteredPollJob, outcome: PollOutcome) => void;

type CheckReading = { kind: "running" | "done" | "failed" | "invalid"; output: string };

interface WatchedJob {
  readonly botId: BotId;
  readonly registered: RegisteredPollJob;
  timer: ReturnType<typeof setTimeout> | undefined;
  lastOutput: string | undefined;
  lastProgressAt: number;
}

function tail(text: string): string {
  return text.length <= MAX_OUTPUT_CHARS ? text : text.slice(-MAX_OUTPUT_CHARS);
}

function readCheck(result: CaptureResult): CheckReading {
  const stdout = result.stdout.trim();
  const status = stdout.split("\n", 1)[0]?.trim();

  if (status === "running" || status === "done" || status === "failed") {
    return { kind: status, output: stdout };
  }

  const stderr = result.stderr.trim();

  return {
    kind: "invalid",
    output: [
      `The check exited with code ${result.code} without printing running, done, or failed as its first line.`,
      stdout !== "" ? `stdout:\n${stdout}` : "",
      stderr !== "" ? `stderr:\n${stderr}` : "",
    ]
      .filter((part) => part !== "")
      .join("\n\n"),
  };
}

/**
 * Watches long-running external tasks (such as coding harness sessions) that agent runs register
 * over RPC, and starts a follow-up run in the originating session when one finishes or stalls.
 */
export class Poller {
  readonly #table: PollJobTable;
  readonly #runner: AgentProcessRunner;
  readonly #botDir: (botId: BotId) => string | undefined;
  readonly #onFire: PollFire;
  readonly #jobs = new Map<BotId, Map<EntryName, WatchedJob>>();

  constructor({
    table,
    runner,
    botDir,
    onFire,
  }: {
    table: PollJobTable;
    runner: AgentProcessRunner;
    botDir: (botId: BotId) => string | undefined;
    onFire: PollFire;
  }) {
    this.#table = table;
    this.#runner = runner;
    this.#botDir = botDir;
    this.#onFire = onFire;
  }

  loadAll(): void {
    this.stopAll();

    for (const { botId, job } of this.#table.listAll()) {
      this.#watch(botId, job);
    }
  }

  register(botId: BotId, input: RegisterPollJobInput, sessionId: SessionId): RegisteredPollJob {
    const { name, ...job } = input;
    const registered: RegisteredPollJob = {
      name,
      job,
      registeredAt: new Date().toISOString(),
      sessionId,
    };

    this.#table.upsert(botId, registered);
    this.#watch(botId, registered);

    return registered;
  }

  list(botId: BotId): RegisteredPollJob[] {
    return [...(this.#jobs.get(botId)?.values() ?? [])].map((watched) => watched.registered);
  }

  cancel(botId: BotId, name: EntryName): boolean {
    const jobs = this.#jobs.get(botId);
    const watched = jobs?.get(name);

    clearTimeout(watched?.timer);
    jobs?.delete(name);
    this.#table.delete(botId, name);

    return watched !== undefined;
  }

  cancelBySession(sessionId: SessionId): void {
    for (const [botId, jobs] of this.#jobs) {
      for (const [name, watched] of jobs) {
        if (watched.registered.sessionId === sessionId) {
          this.cancel(botId, name);
        }
      }
    }
  }

  cancelByBot(botId: BotId): void {
    for (const name of this.#jobs.get(botId)?.keys() ?? []) {
      this.cancel(botId, name);
    }

    this.#jobs.delete(botId);
  }

  stopAll(): void {
    for (const jobs of this.#jobs.values()) {
      for (const watched of jobs.values()) {
        clearTimeout(watched.timer);
      }
    }

    this.#jobs.clear();
  }

  #watch(botId: BotId, registered: RegisteredPollJob): void {
    let jobs = this.#jobs.get(botId);

    if (jobs === undefined) {
      jobs = new Map();
      this.#jobs.set(botId, jobs);
    }

    clearTimeout(jobs.get(registered.name)?.timer);

    const watched: WatchedJob = {
      botId,
      registered,
      timer: undefined,
      lastOutput: undefined,
      lastProgressAt: Date.now(),
    };

    jobs.set(registered.name, watched);
    this.#scheduleCheck(watched);
  }

  #scheduleCheck(watched: WatchedJob): void {
    watched.timer = setTimeout(() => {
      void this.#check(watched);
    }, watched.registered.job.intervalSeconds * 1000);
  }

  #isCurrent(watched: WatchedJob): boolean {
    return this.#jobs.get(watched.botId)?.get(watched.registered.name) === watched;
  }

  async #check(watched: WatchedJob): Promise<void> {
    const cwd = this.#botDir(watched.botId);

    if (cwd === undefined) {
      this.#scheduleCheck(watched);

      return;
    }

    const result = await this.#runner.capture(watched.registered.job.check.command, {
      timeoutMs: CHECK_TIMEOUT_MS,
      cwd,
    });

    if (!this.#isCurrent(watched)) {
      return;
    }

    const reading = readCheck(result);

    if (reading.kind === "done" || reading.kind === "failed") {
      this.#finish(watched, { status: reading.kind, output: reading.output });

      return;
    }

    const now = Date.now();

    if (reading.kind === "running" && reading.output !== watched.lastOutput) {
      watched.lastOutput = reading.output;
      watched.lastProgressAt = now;
    } else if (now - watched.lastProgressAt >= watched.registered.job.stallAfterSeconds * 1000) {
      this.#finish(watched, { status: "stalled", output: reading.output });

      return;
    }

    this.#scheduleCheck(watched);
  }

  #finish(watched: WatchedJob, outcome: PollOutcome): void {
    this.cancel(watched.botId, watched.registered.name);

    try {
      this.#onFire(watched.botId, watched.registered, {
        ...outcome,
        output: tail(outcome.output),
      });
    } catch (error) {
      console.error(
        `failed to start follow-up turn for poll job ${watched.registered.name}`,
        error,
      );
    }
  }
}
