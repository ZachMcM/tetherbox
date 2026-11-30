import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { IntegrationSummary } from "@tetherbox/core/app";
import { cliStatusQueryOptions, secretListQueryOptions } from "../../lib/queries.ts";
import { useCliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import {
  getIntegrationReadiness,
  integrationKey,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";

export function useIntegrationSetupState({
  profileId,
  integrations,
}: {
  profileId: string;
  integrations: readonly IntegrationSummary[];
}) {
  const secretsQuery = useQuery(secretListQueryOptions({ kind: "profile", profileId }));
  const cliStatusQuery = useQuery({
    ...cliStatusQueryOptions(profileId),
    refetchOnWindowFocus: "always",
  });
  const installRunner = useCliInstallRunner();

  const secrets = secretsQuery.data?.secrets;
  const cliStatuses = cliStatusQuery.data?.clis;

  const readinessByKey = useMemo(() => {
    const map = new Map<string, IntegrationReadiness>();

    for (const integration of integrations) {
      map.set(
        integrationKey(integration),
        getIntegrationReadiness(integration, { secrets, cliStatuses }),
      );
    }

    return map;
  }, [integrations, secrets, cliStatuses]);

  const statusQueries = [cliStatusQuery, secretsQuery];

  return {
    readinessByKey,
    installRunner,
    statusError: statusQueries.find((query) => query.error !== null)?.error ?? null,
  };
}
