import type { IntegrationConfig, IntegrationSummary } from "@tetherbox/core/app";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import {
  isIntegrationConfigValid,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";
import { isCliInstalling, type CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";

function cliInstallStatus(
  readiness: IntegrationReadiness,
  installRunner: CliInstallRunner,
): "running" | "completed" | "failed" | undefined {
  const cliId = readiness.cliEntry?.integrationId;

  if (cliId === undefined) {
    return undefined;
  }

  return isCliInstalling(installRunner, cliId) ? "running" : installRunner.jobs[cliId]?.status;
}

export function integrationStatusBadge(
  integration: IntegrationSummary,
  readiness: IntegrationReadiness | undefined,
  integrationConfig: IntegrationConfig,
  installRunner: CliInstallRunner,
) {
  if (readiness === undefined) {
    return null;
  }

  if (!readiness.isStatusLoaded) {
    return <StatusBadge status="pending">Checking…</StatusBadge>;
  }

  const installStatus = cliInstallStatus(readiness, installRunner);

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

  if (!isIntegrationConfigValid(integration, integrationConfig)) {
    return <StatusBadge status="attention">Needs config</StatusBadge>;
  }

  return <StatusBadge status="success">Ready</StatusBadge>;
}
