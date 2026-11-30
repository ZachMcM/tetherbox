import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { IntegrationConfig, IntegrationSummary, ProfileDetail } from "@tetherbox/core/app";
import { PlusIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../../lib/api.ts";
import {
  INTEGRATION_GROUPS,
  integrationGroup,
  integrationKey,
  isIntegrationConfigValid,
  type IntegrationGroup,
} from "../../../lib/integration-readiness.ts";
import { startersQueryOptions } from "../../../lib/queries.ts";
import { useIntegrationSetupState } from "../../integration-setup/use-integration-setup-state.ts";
import { SettingGroup } from "../shared.tsx";
import { AddStarterDialog } from "./add-starter-dialog.tsx";
import { IntegrationRow } from "./integration-row.tsx";

export function IntegrationsGroup({
  profile,
  onUpdated,
}: {
  profile: ProfileDetail;
  onUpdated: (data: { profile: ProfileDetail }) => void;
}) {
  const profileId = profile.id;
  const startersQuery = useQuery(startersQueryOptions);
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [addingGroup, setAddingGroup] = useState<IntegrationGroup | null>(null);

  const ownedKeys = new Set(profile.integrations.map(integrationKey));
  const integrationStarters = (startersQuery.data?.starters ?? []).flatMap((starter) =>
    starter.kind === "mcp" || ownedKeys.has(integrationKey(starter)) ? [] : [starter],
  );
  const pending = integrationStarters.filter((starter) => pendingKeys.has(integrationKey(starter)));
  const shown = [...profile.integrations, ...pending];
  const setup = useIntegrationSetupState({ profileId, integrations: shown });
  const { readinessByKey, installRunner, oauthPresets, oauthLogins, statusError } = setup;

  const closePending = (integration: IntegrationSummary) => {
    const key = integrationKey(integration);

    setPendingKeys((prev) => new Set([...prev].filter((entry) => entry !== key)));
  };

  const configureMutation = useMutation({
    mutationFn: async (integrationConfig: IntegrationConfig) =>
      unwrapJson(
        await appClient.profiles[":profileId"].$patch({
          param: { profileId },
          json: { integrationConfig },
        }),
      ),
    onSuccess: onUpdated,
  });

  const removeMutation = useMutation({
    mutationFn: async (integration: IntegrationSummary) =>
      unwrapJson(
        await appClient.profiles[":profileId"].integrations[":kind"][":name"].$delete({
          param: { profileId, kind: integration.kind, name: integration.id },
        }),
      ),
    onSuccess: onUpdated,
  });

  const addMutation = useMutation({
    mutationFn: async ({
      starter,
      config,
    }: {
      starter: IntegrationSummary;
      config: Record<string, string>;
    }) =>
      unwrapJson(
        await appClient.profiles[":profileId"].starters[":starterId"].$post({
          param: { profileId, starterId: starter.id },
          json: { config },
        }),
      ),
    onSuccess: (data, { starter }) => {
      closePending(starter);
      onUpdated(data);
      toast.add({ type: "success", title: `Added ${starter.name}` });
    },
  });

  const needsAttention = (integration: IntegrationSummary) => {
    const readiness = readinessByKey.get(integrationKey(integration));

    return (
      readiness?.isStatusLoaded === true &&
      (!readiness.isVmReady ||
        !isIntegrationConfigValid(integration, profile.config.integrationConfig))
    );
  };

  const handleAdd = (starter: IntegrationSummary) => {
    const key = integrationKey(starter);

    setExpanded((prev) => ({ ...prev, [key]: true }));

    if (starter.configFields.length > 0) {
      setPendingKeys((prev) => new Set([...prev, key]));

      return;
    }

    addMutation.mutate({ starter, config: {} });
  };

  const handleSaveConfig = async (
    integration: IntegrationSummary,
    values: Record<string, string>,
  ) => {
    if (pendingKeys.has(integrationKey(integration))) {
      await addMutation.mutateAsync({ starter: integration, config: values });
    } else {
      await configureMutation.mutateAsync({ [integration.id]: values });
      toast.add({ type: "success", title: `Updated ${integration.name} settings` });
    }
  };

  const busy = configureMutation.isPending || removeMutation.isPending || addMutation.isPending;
  const error =
    statusError ?? configureMutation.error ?? removeMutation.error ?? addMutation.error ?? null;

  return (
    <>
      {INTEGRATION_GROUPS.map(({ group, label, empty }) => {
        const rows = shown.filter((integration) => integrationGroup(integration) === group);
        const candidates = integrationStarters.filter(
          (starter) =>
            integrationGroup(starter) === group && !pendingKeys.has(integrationKey(starter)),
        );

        return (
          <SettingGroup
            key={group}
            title={label}
            action={
              candidates.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setAddingGroup(group)}
                >
                  <PlusIcon data-icon="inline-start" />
                  <span>Add</span>
                </Button>
              )
            }
          >
            {rows.length === 0 ? (
              <div className="px-4 py-4 text-xs text-muted-foreground">{empty}</div>
            ) : (
              rows.map((integration) => {
                const key = integrationKey(integration);

                return (
                  <IntegrationRow
                    key={key}
                    profile={profile}
                    integration={integration}
                    readiness={readinessByKey.get(key)}
                    oauthPresets={oauthPresets}
                    oauthLogins={oauthLogins}
                    installRunner={installRunner}
                    expanded={expanded[key] ?? needsAttention(integration)}
                    pendingAdd={pendingKeys.has(key)}
                    busy={busy}
                    onToggleExpand={() =>
                      setExpanded((prev) => ({
                        ...prev,
                        [key]: !(prev[key] ?? needsAttention(integration)),
                      }))
                    }
                    onRemove={() =>
                      pendingKeys.has(key)
                        ? closePending(integration)
                        : removeMutation.mutate(integration)
                    }
                    onSaveConfig={(values) => handleSaveConfig(integration, values)}
                    onCancelPending={() => closePending(integration)}
                  />
                );
              })
            )}
          </SettingGroup>
        );
      })}

      <AddStarterDialog
        open={addingGroup !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAddingGroup(null);
          }
        }}
        title={`Add ${INTEGRATION_GROUPS.find((entry) => entry.group === addingGroup)?.label ?? ""}`}
        starters={integrationStarters.filter(
          (starter) => addingGroup !== null && integrationGroup(starter) === addingGroup,
        )}
        onSelect={handleAdd}
      />

      {error !== null && <FieldError>{error.message}</FieldError>}
    </>
  );
}
