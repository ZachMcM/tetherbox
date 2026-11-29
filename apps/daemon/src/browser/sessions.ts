import {
  browserProfileEnv,
  browserSessionEnv,
  type BrowserSession,
  type ProfileId,
} from "@tetherbox/core";
import type { AgentProcessRunner, CaptureResult } from "../clis/agent-process.ts";

const COMMAND_TIMEOUT_MS = 30_000;

export interface BrowserSessionRef {
  profileId: ProfileId;
  session: BrowserSession;
}

/**
 * Drives a profile's Chromium as the agent user through the `agent-browser` wrapper the agent
 * ships, the same command agent runs use.
 */
export class BrowserSessions {
  readonly #runner: AgentProcessRunner;
  readonly #bin: string;

  constructor({ runner, bin }: { runner: AgentProcessRunner; bin: string }) {
    this.#runner = runner;
    this.#bin = bin;
  }

  run(ref: BrowserSessionRef, args: readonly string[]): Promise<CaptureResult> {
    return this.#runner.capture([this.#bin, ...args], {
      timeoutMs: COMMAND_TIMEOUT_MS,
      env: browserSessionEnv(ref),
    });
  }

  /** Closes the session's tab. A session that never opened the browser costs one process spawn. */
  async close(ref: BrowserSessionRef): Promise<void> {
    const result = await this.run(ref, ["close"]);

    if (result.code !== 0) {
      console.warn(
        `could not close browser session ${ref.session} for profile ${ref.profileId}: ${result.stderr.trim()}`,
      );
    }
  }

  async deleteProfileData(profileId: ProfileId): Promise<void> {
    const result = await this.#runner.capture([this.#bin, "delete-profile-data"], {
      timeoutMs: COMMAND_TIMEOUT_MS,
      env: browserProfileEnv(profileId),
    });

    if (result.code !== 0) {
      console.warn(
        `could not delete browser data for profile ${profileId}: ${result.stderr.trim()}`,
      );
    }
  }
}
