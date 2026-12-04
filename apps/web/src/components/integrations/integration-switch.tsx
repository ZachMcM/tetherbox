import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { integrationKey, type InstalledIntegration, type BotId } from "@tetherbox/core/app";
import { Switch } from "@tetherbox/ui/components/switch";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { integrationsQueryOptions, invalidateIntegrations } from "../../lib/queries.ts";
import { installedRef, integrationParams } from "./installed-integration.tsx";

export function IntegrationSwitch({
  entry,
  botId,
  label,
}: {
  entry: InstalledIntegration;
  botId: BotId;
  label: string;
}) {
  const queryClient = useQueryClient();
  const ref = installedRef(entry);
  const { kind, id: name } = integrationParams(ref);
  const mutationKey = ["integration-enablement", integrationKey(ref), botId];
  const pending = useMutationState({
    filters: { mutationKey, exact: true, status: "pending" },
    select: ({ state }) => state.variables,
  }).at(-1);
  const mutation = useMutation({
    mutationKey,
    mutationFn: async (enabled: boolean) =>
      unwrapJson(
        await appClient.integrations[":kind"][":name"].bots[":botId"].$put({
          param: { kind, name, botId },
          json: { enabled },
        }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(integrationsQueryOptions.queryKey, data);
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
      checked={typeof pending === "boolean" ? pending : entry.enabledBotIds.includes(botId)}
      disabled={typeof pending === "boolean"}
      onCheckedChange={(enabled) => mutation.mutate(enabled)}
    />
  );
}
