import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IntegrationRef } from "@tetherbox/core/app";
import { appClient, unwrapJson } from "../../lib/api.ts";
import {
  integrationsQueryOptions,
  invalidateCredentialQueries,
  invalidateIntegrations,
} from "../../lib/queries.ts";
import { integrationParams } from "./installed-integration.tsx";

export function useRemoveIntegration(ref: IntegrationRef) {
  const queryClient = useQueryClient();
  const { kind, id } = integrationParams(ref);

  return useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.integrations[":kind"][":name"].$delete({ param: { kind, name: id } }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(integrationsQueryOptions.queryKey, data);
      invalidateIntegrations(queryClient);
      if (kind === "mcp") {
        invalidateCredentialQueries(queryClient);
      }
    },
  });
}
