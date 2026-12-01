import { browserSessionEnv, type BrowserSession } from "@tetherbox/core";
import type { AgentProcessRunner, CaptureResult } from "../clis/agent-process.ts";

const COMMAND_TIMEOUT_MS = 30_000;

export class BrowserSessions {
  readonly #runner: AgentProcessRunner;
  readonly #bin: string;

  constructor({ runner, bin }: { runner: AgentProcessRunner; bin: string }) {
    this.#runner = runner;
    this.#bin = bin;
  }

  run(session: BrowserSession, args: readonly string[]): Promise<CaptureResult> {
    return this.#runner.capture([this.#bin, ...args], {
      timeoutMs: COMMAND_TIMEOUT_MS,
      env: browserSessionEnv(session),
    });
  }

  /** Closes the session's tab. A session that never opened the browser costs one process spawn. */
  async close(session: BrowserSession): Promise<void> {
    const result = await this.run(session, ["close"]);

    if (result.code !== 0) {
      console.warn(`could not close browser session ${session}: ${result.stderr.trim()}`);
    }
  }
}
