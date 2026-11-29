import { delimiter } from "node:path";
import { fileURLToPath } from "node:url";
import { browserSessionEnv, browserSessionForRun, type TurnInput } from "@tetherbox/core";

const browserBinDir = fileURLToPath(new URL("../bin", import.meta.url));

/**
 * Puts the `agent-browser` wrapper first on PATH for every command this turn runs and tells it
 * which profile's Chromium and which tab to use.
 */
export function exposeBrowser({ profileId, runId }: Pick<TurnInput, "profileId" | "runId">): void {
  Object.assign(
    process.env,
    browserSessionEnv({ profileId, session: browserSessionForRun(runId) }),
  );

  process.env.PATH = `${browserBinDir}${delimiter}${process.env.PATH}`;
}
