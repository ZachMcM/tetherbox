import type { ProfileValidationHandlers } from "@tetherbox/core";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import { loadProfile, type ProfileRegistry } from "../../../profiles/registry.ts";

export function createProfileValidationHandlers({
  integrations,
  registry,
}: {
  integrations: IntegrationRegistry;
  registry: ProfileRegistry;
}): ProfileValidationHandlers {
  return {
    async validate(run) {
      const profile = registry.get(run.profileId);

      if (profile === undefined) {
        return { ok: false, issues: [{ file: run.profileId, message: "profile is not loaded" }] };
      }

      const load = await loadProfile(profile.id, profile.dir);

      const issues = [...load.issues, ...(await integrations.read()).issues];

      return issues.length === 0 ? { ok: true } : { ok: false, issues };
    },
  };
}
