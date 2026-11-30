import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { IntegrationSummary } from "@tetherbox/core/app";
import { clearSettledCliInstallJobs } from "../../lib/live/cli-store.ts";
import {
  cliStatusQueryOptions,
  integrationsQueryOptions,
  oauthPresetsQueryOptions,
  profileOAuthLoginsQueryOptions,
  secretListQueryOptions,
} from "../../lib/queries.ts";
import { useCliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import {
  getIntegrationReadiness,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";

function withoutProfileCredentials({
  oauthPreset: _oauthPreset,
  mcpServer: _mcpServer,
  cli,
  ...integration
}: IntegrationSummary): IntegrationSummary {
  return {
    ...integration,
    secrets: [],
    ...(cli !== undefined ? { cli: { ...cli, hasAuth: false } } : {}),
  };
}

export function useIntegrationSetupState(profileId: string | undefined) {
  const hasProfile = profileId !== undefined;
  const integrationsQuery = useQuery(integrationsQueryOptions);
  const secretsQuery = useQuery({
    ...secretListQueryOptions({ kind: "profile", profileId: profileId ?? "" }),
    enabled: hasProfile,
  });
  const oauthPresetsQuery = useQuery({
    ...oauthPresetsQueryOptions,
    refetchOnWindowFocus: "always",
  });
  const oauthLoginsQuery = useQuery({
    ...profileOAuthLoginsQueryOptions(profileId ?? ""),
    enabled: hasProfile,
    refetchOnWindowFocus: "always",
  });
  const cliStatusQuery = useQuery({
    ...cliStatusQueryOptions(profileId),
    refetchOnWindowFocus: "always",
  });
  const installRunner = useCliInstallRunner();

  const integrations = integrationsQuery.data?.integrations ?? [];
  const oauthPresets = oauthPresetsQuery.data?.presets ?? [];
  const secrets = secretsQuery.data?.secrets;
  const oauthLogins = oauthLoginsQuery.data?.logins;
  const cliStatuses = cliStatusQuery.data?.clis;

  const readinessById = useMemo(() => {
    const map = new Map<string, IntegrationReadiness>();

    for (const integration of integrations) {
      map.set(
        integration.catalogId,
        getIntegrationReadiness(hasProfile ? integration : withoutProfileCredentials(integration), {
          secrets,
          oauthLogins,
          cliStatuses,
        }),
      );
    }

    return map;
  }, [integrations, hasProfile, secrets, oauthLogins, cliStatuses]);

  const statusQueries = [
    cliStatusQuery,
    oauthPresetsQuery,
    ...(hasProfile ? [secretsQuery, oauthLoginsQuery] : []),
  ];

  const refreshStatus = () => {
    clearSettledCliInstallJobs();

    for (const query of statusQueries) {
      void query.refetch();
    }
  };

  return {
    integrations,
    integrationsQuery,
    oauthPresets,
    oauthLogins: oauthLogins ?? [],
    readinessById,
    installRunner,
    isRefreshing: statusQueries.some((query) => query.isFetching),
    statusPending: statusQueries.some((query) => query.isPending),
    statusError: statusQueries.find((query) => query.error !== null)?.error ?? null,
    refreshStatus,
  };
}
