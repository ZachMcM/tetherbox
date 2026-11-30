import type { CliHandlers } from "@tetherbox/core";
import type { CliAuthFlows } from "../../../clis/auth-flows.ts";
import type { CliInstallJobs } from "../../../clis/install-jobs.ts";
import type { CliStatusProbe } from "../../../clis/status.ts";

export function createCliHandlers({
  cliStatus,
  cliInstalls,
  cliAuthFlows,
}: {
  cliStatus: CliStatusProbe;
  cliInstalls: CliInstallJobs;
  cliAuthFlows: CliAuthFlows;
}): CliHandlers {
  return {
    listStatuses: async () =>
      (await cliStatus.list()).map((entry) => ({
        ...entry,
        installJob: cliInstalls.latest(entry.integrationId),
      })),
    startInstall: (integrationId) => cliInstalls.start(integrationId),
    getInstallJob: (jobId) => cliInstalls.get(jobId),
    startAuth: (integrationId) => cliAuthFlows.start(integrationId),
    getAuthFlow: (flowId) => cliAuthFlows.get(flowId),
    respondAuthFlow: (flowId, value) => cliAuthFlows.respond(flowId, value),
    cancelAuthFlow: (flowId) => cliAuthFlows.cancel(flowId),
  };
}
