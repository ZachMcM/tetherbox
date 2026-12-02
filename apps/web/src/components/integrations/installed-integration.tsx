import { useQuery } from "@tanstack/react-query";
import {
  integrationKey,
  type IntegrationConfig,
  type IntegrationRef,
  type InstalledIntegration,
  type McpStarter,
} from "@tetherbox/core/app";
import { getIntegrationReadiness } from "../../lib/integration-readiness.ts";
import { integrationHasUnfinishedSteps } from "../../lib/integration-steps.ts";
import {
  cliStatusQueryOptions,
  oauthLoginsQueryOptions,
  secretsQueryOptions,
} from "../../lib/queries.ts";
import { useMcpConnection } from "../auth-setup/mcp-connect-form.tsx";
import { IntegrationIcon } from "../integration-icons.tsx";
import { findMcpStarter, McpServerIcon, useMcpStarters } from "./mcp-server-info.tsx";

export function installedRef(entry: InstalledIntegration): IntegrationRef {
  return entry.kind === "mcp" ? entry : entry.integration;
}

export function integrationParams(ref: IntegrationRef) {
  return { kind: ref.kind, id: ref.kind === "mcp" ? ref.name : ref.id };
}

export function findInstalled(entries: readonly InstalledIntegration[], ref: IntegrationRef) {
  return entries.find((entry) => integrationKey(installedRef(entry)) === integrationKey(ref));
}

export function installedName(entry: InstalledIntegration, starters: readonly McpStarter[]) {
  return entry.kind === "mcp"
    ? (findMcpStarter(starters, entry.name)?.name ?? entry.name)
    : entry.integration.name;
}

export function installedByName(
  entries: readonly InstalledIntegration[],
  starters: readonly McpStarter[],
) {
  return entries
    .map((entry) => ({ entry, name: installedName(entry, starters) }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

export function InstalledIcon({
  entry,
  className,
}: {
  entry: InstalledIntegration;
  className?: string;
}) {
  const starters = useMcpStarters();

  return entry.kind === "mcp" ? (
    <McpServerIcon starter={findMcpStarter(starters, entry.name)} className={className} />
  ) : (
    <IntegrationIcon integration={entry.integration} className={className} />
  );
}

export function useIntegrationSetupState(entry: InstalledIntegration, config: IntegrationConfig) {
  const integration = entry.kind === "mcp" ? undefined : entry.integration;
  const secrets = useQuery({
    ...secretsQueryOptions,
    enabled: integration?.secrets.some((secret) => secret.kind !== "oauth") === true,
  });
  const logins = useQuery({
    ...oauthLoginsQueryOptions,
    enabled: integration?.secrets.some((secret) => secret.kind === "oauth") === true,
    refetchOnWindowFocus: "always",
  });
  const statuses = useQuery({
    ...cliStatusQueryOptions,
    enabled: integration?.cli !== undefined,
    refetchOnWindowFocus: "always",
  });
  const connection = useMcpConnection(entry.kind === "mcp" ? entry : undefined);

  if (entry.kind === "mcp") {
    return {
      kind: "mcp" as const,
      entry,
      needsSetup: connection.loaded && !connection.connected,
      connection,
    };
  }

  const readiness = getIntegrationReadiness(entry.integration, {
    secrets: secrets.data?.secrets,
    oauthLogins: logins.data?.logins,
    cliStatuses: statuses.data?.clis,
  });

  return {
    kind: "file" as const,
    integration: entry.integration,
    needsSetup: integrationHasUnfinishedSteps({
      integration: entry.integration,
      readiness,
      integrationConfig: config,
    }),
    readiness,
    error: secrets.error ?? logins.error ?? statuses.error,
  };
}
