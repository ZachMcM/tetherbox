import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { ProfileDetail, IntegrationConfig, IntegrationSummary } from "@tetherbox/core/app";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../../lib/api.ts";
import { CliInstallCard } from "../../cli-setup/cli-install-card.tsx";
import { type useIntegrationSetupState } from "../../integration-setup/use-integration-setup-state.ts";
import {
  selectInstallEntries,
  INTEGRATION_CATEGORY_ORDER,
} from "../../../lib/integration-readiness.ts";
import { SettingGroup } from "../shared.tsx";
import { IntegrationCatalogRow } from "./integration-catalog-row.tsx";

export function IntegrationsGroup({
  profile,
  setup,
  onUpdated,
}: {
  profile: ProfileDetail;
  setup: ReturnType<typeof useIntegrationSetupState>;
  onUpdated: (data: { profile: ProfileDetail }) => void;
}) {
  const profileId = profile.id;
  const {
    integrations,
    integrationsQuery,
    oauthPresets,
    oauthLogins,
    readinessById,
    installRunner,
    isRefreshing,
    statusError,
    refreshStatus,
  } = setup;
  const [expandedIntegrations, setExpandedIntegrations] = useState<Record<string, boolean>>({});
  const [pendingEnableIds, setPendingEnableIds] = useState<Record<string, boolean>>({});

  const updateIntegrationsMutation = useMutation({
    mutationFn: async (input: { integrations: string[]; integrationConfig: IntegrationConfig }) =>
      unwrapJson(
        await appClient.profiles[":profileId"].$patch({
          param: { profileId },
          json: input,
        }),
      ),
    onSuccess: onUpdated,
  });

  const [updatingIntegrationIds, setUpdatingIntegrationIds] = useState<Record<string, boolean>>({});

  const updateIntegrationMutation = useMutation({
    onMutate: (integration: IntegrationSummary) => {
      setUpdatingIntegrationIds((prev) => ({ ...prev, [integration.id]: true }));
    },
    onSettled: (_data, _error, integration) => {
      setUpdatingIntegrationIds((prev) => ({ ...prev, [integration.id]: false }));
    },
    mutationFn: async (integration: IntegrationSummary) =>
      unwrapJson(
        await appClient.profiles[":profileId"].integrations[":integrationId"].update.$post({
          param: { profileId, integrationId: integration.id },
        }),
      ),
    onSuccess: (data, integration) => {
      onUpdated(data);
      toast.add({ type: "success", title: `Updated ${integration.name} from the library` });
    },
  });

  const enabledSet = new Set(profile.config.integrations);
  const updateSet = new Set(profile.integrationUpdates);
  const enabledSummaries = integrations.filter((integration) => enabledSet.has(integration.id));
  const missingInstallEntries = selectInstallEntries(
    enabledSummaries,
    readinessById,
    installRunner,
  );

  const nextOrderedIntegrations = (nextSet: Set<string>): string[] =>
    integrations
      .filter((integration) => nextSet.has(integration.id))
      .map((integration) => integration.id);

  const handleToggleIntegration = (integration: IntegrationSummary, checked: boolean) => {
    if (!checked) {
      if (pendingEnableIds[integration.id]) {
        setPendingEnableIds((prev) => ({ ...prev, [integration.id]: false }));
        setExpandedIntegrations((prev) => ({ ...prev, [integration.id]: false }));

        return;
      }

      const nextSet = new Set(profile.config.integrations);

      nextSet.delete(integration.id);

      const nextConfig: Record<string, Record<string, string>> = {};

      for (const [id, fields] of Object.entries(profile.config.integrationConfig)) {
        if (nextSet.has(id)) {
          nextConfig[id] = fields;
        }
      }

      setExpandedIntegrations((prev) => ({ ...prev, [integration.id]: false }));
      updateIntegrationsMutation.mutate({
        integrations: nextOrderedIntegrations(nextSet),
        integrationConfig: nextConfig,
      });

      return;
    }

    if (integration.configFields.length > 0) {
      setPendingEnableIds((prev) => ({ ...prev, [integration.id]: true }));
      setExpandedIntegrations((prev) => ({ ...prev, [integration.id]: true }));

      return;
    }

    const nextSet = new Set(profile.config.integrations);

    nextSet.add(integration.id);

    const readiness = readinessById.get(integration.id);
    const shouldExpand =
      readiness !== undefined &&
      (!readiness.isVmReady ||
        readiness.hasUnverifiedCliAuth ||
        integration.setupNote !== undefined);

    if (shouldExpand) {
      setExpandedIntegrations((prev) => ({ ...prev, [integration.id]: true }));
    }

    updateIntegrationsMutation.mutate({
      integrations: nextOrderedIntegrations(nextSet),
      integrationConfig: profile.config.integrationConfig,
    });
  };

  const handleSaveIntegrationConfig = async (
    integration: IntegrationSummary,
    values: Record<string, string>,
  ) => {
    const nextSet = new Set(profile.config.integrations);

    nextSet.add(integration.id);

    const nextConfig: IntegrationConfig = {
      ...profile.config.integrationConfig,
      [integration.id]: values,
    };

    await updateIntegrationsMutation.mutateAsync({
      integrations: nextOrderedIntegrations(nextSet),
      integrationConfig: nextConfig,
    });

    setPendingEnableIds((prev) => ({ ...prev, [integration.id]: false }));

    const readiness = readinessById.get(integration.id);

    if (
      readiness?.isVmReady &&
      !readiness.hasUnverifiedCliAuth &&
      integration.setupNote === undefined
    ) {
      setExpandedIntegrations((prev) => ({ ...prev, [integration.id]: false }));
    }

    toast.add({
      type: "success",
      title: enabledSet.has(integration.id)
        ? `Updated ${integration.name} settings`
        : `Enabled ${integration.name}`,
    });
  };

  return (
    <>
      {missingInstallEntries.length > 0 && (
        <CliInstallCard entries={missingInstallEntries} runner={installRunner} />
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium">Integrations</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Toggle integrations, coding harnesses, and CLIs for this profile. Binaries and
              credentials persist across the VM.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={refreshStatus}
            disabled={isRefreshing}
          >
            <RefreshCwIcon className="size-3.5" />
            <span>Refresh</span>
          </Button>
        </div>

        {integrationsQuery.isPending ? (
          <div className="flex justify-center py-6">
            <Spinner className="size-4 text-muted-foreground" />
          </div>
        ) : integrationsQuery.error !== null ? (
          <FieldError>{integrationsQuery.error.message}</FieldError>
        ) : (
          <div className="space-y-4">
            {INTEGRATION_CATEGORY_ORDER.map(({ category, label }) => {
              const group = integrations.filter((integration) => integration.category === category);

              if (group.length === 0) {
                return null;
              }

              return (
                <SettingGroup key={category} title={label}>
                  {group.map((integration) => (
                    <IntegrationCatalogRow
                      key={`${profile.id}-${integration.id}`}
                      profile={profile}
                      integration={integration}
                      enabled={enabledSet.has(integration.id)}
                      readiness={readinessById.get(integration.id)}
                      oauthPresets={oauthPresets}
                      oauthLogins={oauthLogins}
                      installRunner={installRunner}
                      expanded={expandedIntegrations[integration.id] === true}
                      pendingEnable={pendingEnableIds[integration.id] === true}
                      busy={updateIntegrationsMutation.isPending}
                      updateAvailable={updateSet.has(integration.id)}
                      updating={updatingIntegrationIds[integration.id] === true}
                      onUpdate={() => updateIntegrationMutation.mutate(integration)}
                      onToggleExpand={() =>
                        setExpandedIntegrations((prev) => ({
                          ...prev,
                          [integration.id]: !prev[integration.id],
                        }))
                      }
                      onToggleSwitch={(checked) => handleToggleIntegration(integration, checked)}
                      onSaveConfig={(values) => handleSaveIntegrationConfig(integration, values)}
                      onCancelPending={() => {
                        setPendingEnableIds((prev) => ({ ...prev, [integration.id]: false }));
                        setExpandedIntegrations((prev) => ({ ...prev, [integration.id]: false }));
                      }}
                    />
                  ))}
                </SettingGroup>
              );
            })}
          </div>
        )}

        {statusError !== null && <FieldError>{statusError.message}</FieldError>}
        {updateIntegrationsMutation.error !== null && (
          <FieldError>{updateIntegrationsMutation.error.message}</FieldError>
        )}
        {updateIntegrationMutation.error !== null && (
          <FieldError>{updateIntegrationMutation.error.message}</FieldError>
        )}
      </section>
    </>
  );
}
