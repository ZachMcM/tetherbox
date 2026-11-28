import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { IntegrationSummary } from "@tetherbox/core/app";
import { Trash2Icon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@tetherbox/ui/components/alert-dialog";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, expectOk, queryKeys } from "../../lib/api.ts";
import { integrationsQueryOptions } from "../../lib/queries.ts";
import { integrationKindLabel } from "../../lib/integration-readiness.ts";
import { IntegrationIcon } from "../integration-icons.tsx";
import { SectionHeader, SettingGroup, SettingRow } from "./shared.tsx";

function RemoveLibraryIntegrationButton({
  integration,
  disabled,
  onRemove,
}: {
  integration: IntegrationSummary;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={<Button variant="destructive-outline" size="xs" disabled={disabled} />}
      >
        <Trash2Icon className="size-3.5" />
        <span>Remove</span>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {integration.name} from the library?</AlertDialogTitle>
          <AlertDialogDescription>
            Profiles that already have <code>{integration.id}</code> keep their copy. It comes back
            to the library if one of those profiles changes it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onRemove}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function LibrarySection() {
  const queryClient = useQueryClient();
  const integrationsQuery = useQuery(integrationsQueryOptions);
  const libraryIntegrations = (integrationsQuery.data?.integrations ?? []).filter(
    (integration) => integration.source === "agent",
  );

  const removeMutation = useMutation({
    mutationFn: async (integration: IntegrationSummary) => {
      await expectOk(
        await appClient.integrations[":integrationId"].$delete({
          param: { integrationId: integration.id },
        }),
      );
    },
    onSuccess: (_data, integration) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.integrations });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles });
      toast.add({ type: "success", title: `Removed ${integration.name} from the library` });
    },
  });

  let content = (
    <>
      {libraryIntegrations.map((integration) => (
        <SettingRow
          key={integration.id}
          title={
            <span className="flex items-center gap-2">
              <IntegrationIcon integration={integration} />
              <span>{integration.name}</span>
            </span>
          }
          description={`${integration.id} · ${integrationKindLabel(integration)}`}
          control={
            <RemoveLibraryIntegrationButton
              integration={integration}
              disabled={removeMutation.isPending}
              onRemove={() => removeMutation.mutate(integration)}
            />
          }
        />
      ))}
    </>
  );

  if (integrationsQuery.isPending) {
    content = (
      <div className="flex justify-center p-6">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  } else if (integrationsQuery.error !== null) {
    content = (
      <div className="px-4 py-4 text-xs text-destructive">{integrationsQuery.error.message}</div>
    );
  } else if (libraryIntegrations.length === 0) {
    content = (
      <div className="px-4 py-4 text-xs text-muted-foreground">
        Skills and modules the agent writes in any profile appear here.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Integration library"
        description="Skills and modules the agent wrote in your profiles. Any profile can enable them from its integration list."
      />
      <SettingGroup title="Library integrations">{content}</SettingGroup>
      {removeMutation.error !== null && <FieldError>{removeMutation.error.message}</FieldError>}
    </div>
  );
}
