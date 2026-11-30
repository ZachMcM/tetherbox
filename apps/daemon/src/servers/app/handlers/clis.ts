import type { CliHandlers } from "@tetherbox/core";
import type { CliAuthFlows } from "../../../clis/auth-flows.ts";
import type { CliInstallJobs } from "../../../clis/install-jobs.ts";
import type { CliStatusProbe } from "../../../clis/status.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "./require-profile.ts";

export function createCliHandlers({
  cliStatus,
  cliInstalls,
  cliAuthFlows,
  registry,
}: {
  registry: ProfileRegistry;
  cliStatus: CliStatusProbe;
  cliInstalls: CliInstallJobs;
  cliAuthFlows: CliAuthFlows;
}): CliHandlers {
  return {
    async listStatuses(profileId) {
      if (profileId !== undefined) {
        requireProfile(registry, profileId);
      }

      return (await cliStatus.list(profileId)).map((entry) => ({
        ...entry,
        installJob: cliInstalls.latest(entry.integrationId),
      }));
    },
    startInstall: (integrationId) => cliInstalls.start(integrationId),
    getInstallJob: (jobId) => cliInstalls.get(jobId),
    startAuth(profileId, integrationId) {
      requireProfile(registry, profileId);

      return cliAuthFlows.start(profileId, integrationId);
    },
    getAuthFlow: (flowId) => cliAuthFlows.get(flowId),
    respondAuthFlow: (flowId, value) => cliAuthFlows.respond(flowId, value),
    cancelAuthFlow: (flowId) => cliAuthFlows.cancel(flowId),
  };
}
