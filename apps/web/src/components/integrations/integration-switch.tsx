import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { integrationKey, type InstalledIntegration, type ProfileId } from "@tetherbox/core/app";
import { Switch } from "@tetherbox/ui/components/switch";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { integrationsQueryOptions, invalidateIntegrations } from "../../lib/queries.ts";
import { installedRef, integrationParams } from "./installed-integration.tsx";

export function IntegrationSwitch({
  entry,
  profileId,
  label,
}: {
  entry: InstalledIntegration;
  profileId: ProfileId;
  label: string;
}) {
  const queryClient = useQueryClient();
  const ref = installedRef(entry);
  const { kind, id: name } = integrationParams(ref);
  const mutationKey = ["integration-enablement", integrationKey(ref), profileId];
  const pending = useMutationState({
    filters: { mutationKey, exact: true, status: "pending" },
    select: ({ state }) => state.variables,
  }).at(-1);
  const mutation = useMutation({
    mutationKey,
    mutationFn: async (enabled: boolean) =>
      unwrapJson(
        await appClient.integrations[":kind"][":name"].profiles[":profileId"].$put({
          param: { kind, name, profileId },
          json: { enabled },
        }),
      ),
    onSuccess: (_data, enabled) => {
      queryClient.setQueryData(integrationsQueryOptions.queryKey, (current) =>
        current === undefined
          ? undefined
          : {
              ...current,
              integrations: current.integrations.map((item) => {
                if (integrationKey(installedRef(item)) !== integrationKey(ref)) return item;
                const enabledProfileIds = new Set(item.enabledProfileIds);

                if (enabled) enabledProfileIds.add(profileId);
                else enabledProfileIds.delete(profileId);

                return { ...item, enabledProfileIds: [...enabledProfileIds] };
              }),
            },
      );
      invalidateIntegrations(queryClient);
    },
    onError: (error) => {
      toast.add({
        type: "error",
        title: "Could not change integration",
        description: error.message,
      });
    },
  });

  return (
    <Switch
      aria-label={label}
      checked={typeof pending === "boolean" ? pending : entry.enabledProfileIds.includes(profileId)}
      disabled={typeof pending === "boolean"}
      onCheckedChange={(enabled) => mutation.mutate(enabled)}
    />
  );
}
