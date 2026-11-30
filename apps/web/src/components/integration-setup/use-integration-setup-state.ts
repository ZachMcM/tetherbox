import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { IntegrationSummary } from "@tetherbox/core/app";
import { clearSettledCliInstallJobs } from "../../lib/live/cli-store.ts";
import {
  cliStatusQueryOptions,
  oauthPresetsQueryOptions,
  profileOAuthLoginsQueryOptions,
  secretListQueryOptions,
} from "../../lib/queries.ts";
import { useCliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import {
  getIntegrationReadiness,
  integrationKey,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";

function withoutProfileCredentials({
  oauthPreset: _oauthPreset,
  cli,
  ...integration
}: IntegrationSummary): IntegrationSummary {
  return {
    ...integration,
    secrets: [],
    ...(cli !== undefined ? { cli: { ...cli, hasAuth: false } } : {}),
  };
}

/** Readiness for `integrations` in a profile, or in a profile not created yet. */
export function useIntegrationSetupState({
  profileId,
  integrations,
}: {
  profileId: string | undefined;
  integrations: readonly IntegrationSummary[];
}) {
  const hasProfile = profileId !== undefined;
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

  const oauthPresets = oauthPresetsQuery.data?.presets ?? [];
  const secrets = secretsQuery.data?.secrets;
  const oauthLogins = oauthLoginsQuery.data?.logins;
  const cliStatuses = cliStatusQuery.data?.clis;

  const readinessByKey = useMemo(() => {
    const map = new Map<string, IntegrationReadiness>();

    for (const integration of integrations) {
      map.set(
        integrationKey(integration),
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
    oauthPresets,
    oauthLogins: oauthLogins ?? [],
    readinessByKey,
    installRunner,
    isRefreshing: statusQueries.some((query) => query.isFetching),
    statusPending: statusQueries.some((query) => query.isPending),
    statusError: statusQueries.find((query) => query.error !== null)?.error ?? null,
    refreshStatus,
  };
}
