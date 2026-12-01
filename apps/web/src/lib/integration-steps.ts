import type { IntegrationConfig, IntegrationSummary } from "@tetherbox/core/app";
import { isIntegrationConfigValid, type IntegrationReadiness } from "./integration-readiness.ts";

export function integrationHasUnfinishedSteps({
  integration,
  readiness,
  integrationConfig,
}: {
  integration: IntegrationSummary;
  readiness: IntegrationReadiness;
  integrationConfig: IntegrationConfig;
}): boolean {
  return (
    !isIntegrationConfigValid(integration, integrationConfig) ||
    readiness.missingSecrets.length > 0 ||
    readiness.needsBinaryInstall ||
    readiness.needsCliAuth ||
    readiness.cliEntry?.status.kind === "error"
  );
}
