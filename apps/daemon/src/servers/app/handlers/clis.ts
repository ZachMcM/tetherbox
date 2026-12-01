import type { CliHandlers } from "@tetherbox/core";
import type { CliAuthFlows } from "../../../clis/auth-flows.ts";
import type { CliInstallJobs } from "../../../clis/install-jobs.ts";
import type { CliStatusProbe } from "../../../clis/status.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";

export function createCliHandlers({
  cliStatus,
  cliInstalls,
  cliAuthFlows,
  integrations,
}: {
  integrations: IntegrationRegistry;
  cliStatus: CliStatusProbe;
  cliInstalls: CliInstallJobs;
  cliAuthFlows: CliAuthFlows;
}): CliHandlers {
  return {
    async listStatuses() {
      await integrations.reload();

      return (await cliStatus.list()).map((entry) => ({
        ...entry,
        installJob: cliInstalls.latest(entry.integrationId),
      }));
    },
    async startInstall(integrationId) {
      await integrations.reload();

      return cliInstalls.start(integrationId);
    },
    getInstallJob: (jobId) => cliInstalls.get(jobId),
    async startAuth(integrationId) {
      await integrations.reload();

      return cliAuthFlows.start(integrationId);
    },
    getAuthFlow: (flowId) => cliAuthFlows.get(flowId),
    respondAuthFlow: (flowId, value) => cliAuthFlows.respond(flowId, value),
    cancelAuthFlow: (flowId) => cliAuthFlows.cancel(flowId),
  };
}
