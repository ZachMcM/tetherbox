import { delimiter } from "node:path";
import { fileURLToPath } from "node:url";
import { browserSessionEnv, browserSessionForRun, type TurnInput } from "@tetherbox/core";

const browserBinDir = fileURLToPath(new URL("../bin", import.meta.url));

export function exposeBrowser({ runId }: Pick<TurnInput, "runId">): void {
  Object.assign(process.env, browserSessionEnv(browserSessionForRun(runId)));

  process.env.PATH = `${browserBinDir}${delimiter}${process.env.PATH}`;
}
