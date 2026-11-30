import type {
  CliInstallJobState,
  IntegrationConfig,
  IntegrationSummary,
} from "@tetherbox/core/app";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import {
  isIntegrationConfigValid,
  type IntegrationReadiness,
} from "../../../lib/integration-readiness.ts";

export function integrationStatusBadge(
  integration: IntegrationSummary,
  enabled: boolean,
  readiness: IntegrationReadiness | undefined,
  integrationConfig: IntegrationConfig,
  installStatus: CliInstallJobState["status"] | undefined,
) {
  if (readiness === undefined) {
    return null;
  }

  if (!enabled) {
    return readiness.hasVmRequirements && readiness.isVmReady ? (
      <StatusBadge status="success">Ready on VM</StatusBadge>
    ) : null;
  }

  if (!readiness.isStatusLoaded) {
    return <StatusBadge status="pending">Checking…</StatusBadge>;
  }

  if (readiness.cliEntry?.status.kind === "error") {
    return <StatusBadge status="error">Error</StatusBadge>;
  }

  if (installStatus === "running") {
    return <StatusBadge status="pending">Installing…</StatusBadge>;
  }

  if (installStatus === "failed" && readiness.needsBinaryInstall) {
    return <StatusBadge status="error">Install failed</StatusBadge>;
  }

  if (readiness.needsBinaryInstall && installStatus !== "completed") {
    return <StatusBadge status="attention">Needs install</StatusBadge>;
  }

  if (readiness.needsCliAuth) {
    return <StatusBadge status="attention">Needs sign-in</StatusBadge>;
  }

  if (readiness.missingSecrets.length > 0) {
    return <StatusBadge status="attention">Needs secret</StatusBadge>;
  }

  if (readiness.missingOAuthPreset !== undefined) {
    return <StatusBadge status="attention">Needs OAuth</StatusBadge>;
  }

  if (readiness.missingMcpLogin) {
    return <StatusBadge status="attention">Needs sign-in</StatusBadge>;
  }

  if (!isIntegrationConfigValid(integration, integrationConfig)) {
    return <StatusBadge status="attention">Needs config</StatusBadge>;
  }

  return <StatusBadge status="success">Ready</StatusBadge>;
}
