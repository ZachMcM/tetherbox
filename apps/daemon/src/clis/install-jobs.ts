import { randomUUID } from "node:crypto";
import { RpcError, type CliInstallJobState } from "@tetherbox/core";
import type { DaemonEventBus } from "../events.ts";
import type { IntegrationCatalog } from "../profiles/integration-catalog.ts";
import type { AgentProcessRunner } from "./agent-process.ts";
import { appendOutput } from "./output.ts";
import { probeBinary } from "./status.ts";
import { TrackedRuns, type TrackedRun } from "./tracked-runs.ts";

const INSTALL_TIMEOUT_MS = 5 * 60_000;

type InstallJob = TrackedRun<CliInstallJobState>;

/** Installs into the agent user's home (`~/.local`). */
export class CliInstallJobs {
  readonly #runner: AgentProcessRunner;
  readonly #catalog: IntegrationCatalog;
  readonly #jobs: TrackedRuns<InstallJob>;

  constructor({
    runner,
    catalog,
    events,
  }: {
    runner: AgentProcessRunner;
    catalog: IntegrationCatalog;
    events: DaemonEventBus;
  }) {
    this.#runner = runner;
    this.#catalog = catalog;
    this.#jobs = new TrackedRuns(events, (job) => ({
      kind: "cli_install_updated",
      job: { ...job.state },
    }));
  }

  start(integrationId: string): CliInstallJobState {
    this.#jobs.prune();

    const cli = this.#catalog.getCli(integrationId);

    if (cli === undefined) {
      throw new RpcError(400, `integration "${integrationId}" does not define a CLI`);
    }

    if (cli.install === undefined) {
      throw new RpcError(400, `CLI "${cli.binary}" does not support automatic installation`);
    }

    const latest = this.latest(integrationId);

    if (latest?.status === "running") {
      return latest;
    }

    const id = randomUUID();
    const child = this.#runner.spawn(cli.install.command, {
      stdio: ["ignore", "pipe", "pipe"],
      extraEnv: { NO_COLOR: "1", FORCE_COLOR: "0", CI: "1" },
    });
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, INSTALL_TIMEOUT_MS);

    const job: InstallJob = {
      state: { id, integrationId, binary: cli.binary, status: "running", output: "", error: null },
      child,
      timeout,
    };

    this.#jobs.add(id, job);
    this.#jobs.emitNow(job);

    const onChunk = (chunk: Buffer) => {
      job.state = { ...job.state, output: appendOutput(job.state.output, chunk.toString("utf8")) };
      this.#jobs.scheduleEmit(job);
    };

    child.stdout?.on("data", onChunk);
    child.stderr?.on("data", onChunk);

    child.once("error", (error) => {
      this.#settle(job, { status: "failed", error: error.message });
    });

    child.once("close", (code, signal) => {
      if (job.state.status !== "running") {
        this.#jobs.markSettled(job);

        return;
      }

      if (code === 0) {
        this.#settle(job, { status: "completed", error: null });

        return;
      }

      this.#settle(job, {
        status: "failed",
        error: timedOut
          ? `Install timed out after ${Math.round(INSTALL_TIMEOUT_MS / 60_000)} minutes`
          : `Install exited with ${signal ?? `code ${code ?? 1}`}`,
      });
    });

    return { ...job.state };
  }

  async startIfMissing(integrationId: string): Promise<void> {
    const cli = this.#catalog.getCli(integrationId);

    if (cli?.install === undefined) {
      return;
    }

    if ((await probeBinary(this.#runner, cli.binary)).kind === "missing") {
      this.start(integrationId);
    }
  }

  latest(integrationId: string): CliInstallJobState | null {
    this.#jobs.prune();

    let latest: CliInstallJobState | null = null;

    for (const [, job] of this.#jobs.entries()) {
      if (job.state.integrationId === integrationId) {
        latest = job.state;
      }
    }

    return latest === null ? null : { ...latest };
  }

  get(jobId: string): CliInstallJobState {
    this.#jobs.prune();

    const job = this.#jobs.get(jobId);

    if (job === undefined) {
      throw new RpcError(404, `unknown CLI install job "${jobId}"`);
    }

    return { ...job.state };
  }

  stop(): void {
    this.#jobs.stop();
  }

  #settle(
    job: InstallJob,
    outcome: { status: "completed"; error: null } | { status: "failed"; error: string },
  ): void {
    this.#jobs.settle(job, { ...job.state, ...outcome });
  }
}
