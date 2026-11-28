import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { clearSettledCliInstallJobs } from "../../lib/live/cli-store.ts";
import {
  cliStatusQueryOptions,
  oauthStatusQueryOptions,
  secretsQueryOptions,
  integrationsQueryOptions,
} from "../../lib/queries.ts";
import { useCliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import {
  getIntegrationReadiness,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";

export function useIntegrationSetupState() {
  const integrationsQuery = useQuery(integrationsQueryOptions);
  const secretsQuery = useQuery(secretsQueryOptions);
  const oauthStatusQuery = useQuery({ ...oauthStatusQueryOptions, refetchOnWindowFocus: "always" });
  const cliStatusQuery = useQuery({ ...cliStatusQueryOptions, refetchOnWindowFocus: "always" });
  const installRunner = useCliInstallRunner();

  const integrations = integrationsQuery.data?.integrations ?? [];
  const oauthPresets = oauthStatusQuery.data?.presets ?? [];
  const oauthLogins = oauthStatusQuery.data?.logins ?? [];
  const cliStatuses = cliStatusQuery.data?.clis;

  const readinessById = useMemo(() => {
    const map = new Map<string, IntegrationReadiness>();

    for (const integration of integrations) {
      map.set(
        integration.catalogId,
        getIntegrationReadiness(integration, {
          secrets: secretsQuery.data?.secrets,
          oauthLogins: oauthStatusQuery.data?.logins,
          cliStatuses,
        }),
      );
    }

    return map;
  }, [integrations, secretsQuery.data?.secrets, oauthStatusQuery.data?.logins, cliStatuses]);

  const refreshStatus = () => {
    clearSettledCliInstallJobs();
    void cliStatusQuery.refetch();
    void oauthStatusQuery.refetch();
    void secretsQuery.refetch();
  };

  const isRefreshing =
    cliStatusQuery.isFetching || oauthStatusQuery.isFetching || secretsQuery.isFetching;
  const statusPending =
    cliStatusQuery.isPending || oauthStatusQuery.isPending || secretsQuery.isPending;
  const statusError = cliStatusQuery.error ?? oauthStatusQuery.error ?? secretsQuery.error ?? null;

  return {
    integrations,
    integrationsQuery,
    oauthPresets,
    oauthLogins,
    readinessById,
    installRunner,
    isRefreshing,
    statusPending,
    statusError,
    refreshStatus,
  };
}
