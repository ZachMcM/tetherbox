import type { BrowserHandlers } from "@tetherbox/core";
import type { BrowserSignIns } from "../../../browser/sign-ins.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "./require-profile.ts";

export function createBrowserHandlers({
  registry,
  browserSignIns,
}: {
  registry: ProfileRegistry;
  browserSignIns: BrowserSignIns;
}): BrowserHandlers {
  return {
    async startSignIn(profileId, input) {
      requireProfile(registry, profileId);

      return browserSignIns.start({ profileId, ...input });
    },
    endSignIn: (signInId) => browserSignIns.end(signInId),
  };
}
