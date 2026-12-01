import type { BrowserHandlers } from "@tetherbox/core";
import type { BrowserSignIns } from "../../../browser/sign-ins.ts";

export function createBrowserHandlers({
  browserSignIns,
}: {
  browserSignIns: BrowserSignIns;
}): BrowserHandlers {
  return {
    startSignIn: (input) => browserSignIns.start(input),
    endSignIn: (signInId) => browserSignIns.end(signInId),
  };
}
