import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { ProfileDetail, IntegrationConfig, IntegrationSummary } from "@tetherbox/core/app";
import { PlusIcon, RefreshCwIcon } from "lucide-react";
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
import { AddIntegrationDialog } from "./add-integration-dialog.tsx";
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
  const [addDialogOpen, setAddDialogOpen] = useState(false);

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

  const copyIntegrationMutation = useMutation({
    mutationFn: async (integration: IntegrationSummary) =>
      unwrapJson(
        await appClient.profiles[":profileId"].integrations.copy.$post({
          param: { profileId },
          json: { integrationId: integration.catalogId },
        }),
      ),
    onSuccess: (data, integration) => {
      onUpdated(data);
      toast.add({ type: "success", title: `Copied ${integration.name}` });
    },
  });

  const [updatingIntegrationIds, setUpdatingIntegrationIds] = useState<Record<string, boolean>>({});

  const updateIntegrationMutation = useMutation({
    onMutate: (integration: IntegrationSummary) => {
      setUpdatingIntegrationIds((prev) => ({ ...prev, [integration.catalogId]: true }));
    },
    onSettled: (_data, _error, integration) => {
      setUpdatingIntegrationIds((prev) => ({ ...prev, [integration.catalogId]: false }));
    },
    mutationFn: async (integration: IntegrationSummary) =>
      unwrapJson(
        await appClient.profiles[":profileId"].integrations[":integrationId"].update.$post({
          param: { profileId, integrationId: encodeURIComponent(integration.catalogId) },
        }),
      ),
    onSuccess: (data, integration) => {
      onUpdated(data);
      toast.add({ type: "success", title: `Updated ${integration.name}` });
    },
  });

  const enabledSet = new Set(profile.config.integrations);
  const updateSet = new Set(profile.integrationUpdates);
  const enabledSummaries = integrations.filter((integration) =>
    enabledSet.has(integration.catalogId),
  );
  const shownSummaries = integrations.filter(
    (integration) =>
      enabledSet.has(integration.catalogId) || pendingEnableIds[integration.catalogId] === true,
  );
  const addCandidates = integrations.filter(
    (integration) =>
      !shownSummaries.some(
        (shown) => shown.id === integration.id && shown.kind === integration.kind,
      ),
  );
  const missingInstallEntries = selectInstallEntries(
    enabledSummaries,
    readinessById,
    installRunner,
  );

  const closeRow = (integration: IntegrationSummary) => {
    setPendingEnableIds((prev) => ({ ...prev, [integration.catalogId]: false }));
    setExpandedIntegrations((prev) => ({ ...prev, [integration.catalogId]: false }));
  };

  const expandIfNeedsSetup = (integration: IntegrationSummary) => {
    const readiness = readinessById.get(integration.catalogId);

    if (
      readiness !== undefined &&
      (!readiness.isVmReady ||
        readiness.hasUnverifiedCliAuth ||
        integration.setupNote !== undefined)
    ) {
      setExpandedIntegrations((prev) => ({ ...prev, [integration.catalogId]: true }));
    }
  };

  const handleAddIntegration = (integration: IntegrationSummary) => {
    if (integration.source.kind === "agent") {
      expandIfNeedsSetup(integration);
      copyIntegrationMutation.mutate(integration);

      return;
    }

    if (integration.configFields.length > 0) {
      setPendingEnableIds((prev) => ({ ...prev, [integration.catalogId]: true }));
      setExpandedIntegrations((prev) => ({ ...prev, [integration.catalogId]: true }));

      return;
    }

    expandIfNeedsSetup(integration);
    updateIntegrationsMutation.mutate(
      {
        integrations: [...profile.config.integrations, integration.catalogId],
        integrationConfig: profile.config.integrationConfig,
      },
      { onSuccess: () => toast.add({ type: "success", title: `Enabled ${integration.name}` }) },
    );
  };

  const handleRemoveIntegration = (integration: IntegrationSummary) => {
    closeRow(integration);

    if (!enabledSet.has(integration.catalogId)) {
      return;
    }

    const remaining = enabledSummaries.filter(
      (enabled) => enabled.catalogId !== integration.catalogId,
    );
    const remainingConfigKeys = new Set(remaining.map((enabled) => enabled.id));
    const nextConfig: IntegrationConfig = {};

    for (const [id, fields] of Object.entries(profile.config.integrationConfig)) {
      if (remainingConfigKeys.has(id)) {
        nextConfig[id] = fields;
      }
    }

    updateIntegrationsMutation.mutate({
      integrations: remaining.map((enabled) => enabled.catalogId),
      integrationConfig: nextConfig,
    });
  };

  const handleSaveIntegrationConfig = async (
    integration: IntegrationSummary,
    values: Record<string, string>,
  ) => {
    const nextIds = new Set(profile.config.integrations);

    nextIds.add(integration.catalogId);

    await updateIntegrationsMutation.mutateAsync({
      integrations: [...nextIds],
      integrationConfig: { ...profile.config.integrationConfig, [integration.id]: values },
    });

    setPendingEnableIds((prev) => ({ ...prev, [integration.catalogId]: false }));

    const readiness = readinessById.get(integration.catalogId);

    if (
      readiness?.isVmReady &&
      !readiness.hasUnverifiedCliAuth &&
      integration.setupNote === undefined
    ) {
      setExpandedIntegrations((prev) => ({ ...prev, [integration.catalogId]: false }));
    }

    toast.add({
      type: "success",
      title: enabledSet.has(integration.catalogId)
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
              Integrations, coding harnesses, and CLIs this profile can use. Binaries and
              credentials persist across the VM.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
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
            <Button
              type="button"
              onClick={() => setAddDialogOpen(true)}
              disabled={integrationsQuery.isPending || copyIntegrationMutation.isPending}
            >
              <PlusIcon />
              <span>Add integration</span>
            </Button>
          </div>
        </div>

        <AddIntegrationDialog
          open={addDialogOpen}
          onOpenChange={setAddDialogOpen}
          candidates={addCandidates}
          onSelect={handleAddIntegration}
        />

        {integrationsQuery.isPending ? (
          <div className="flex justify-center py-6">
            <Spinner className="size-4 text-muted-foreground" />
          </div>
        ) : integrationsQuery.error !== null ? (
          <FieldError>{integrationsQuery.error.message}</FieldError>
        ) : (
          <div className="space-y-4">
            {INTEGRATION_CATEGORY_ORDER.map(({ category, label }) => {
              const group = shownSummaries.filter(
                (integration) => integration.category === category,
              );

              if (group.length === 0) {
                return null;
              }

              return (
                <SettingGroup key={category} title={label}>
                  {group.map((integration) => (
                    <IntegrationCatalogRow
                      key={`${profile.id}-${integration.catalogId}`}
                      profile={profile}
                      integration={integration}
                      enabled={enabledSet.has(integration.catalogId)}
                      readiness={readinessById.get(integration.catalogId)}
                      oauthPresets={oauthPresets}
                      oauthLogins={oauthLogins}
                      installRunner={installRunner}
                      expanded={expandedIntegrations[integration.catalogId] === true}
                      pendingEnable={pendingEnableIds[integration.catalogId] === true}
                      busy={updateIntegrationsMutation.isPending}
                      updateAvailable={updateSet.has(integration.catalogId)}
                      updating={updatingIntegrationIds[integration.catalogId] === true}
                      onUpdate={() => updateIntegrationMutation.mutate(integration)}
                      onToggleExpand={() =>
                        setExpandedIntegrations((prev) => ({
                          ...prev,
                          [integration.catalogId]: !prev[integration.catalogId],
                        }))
                      }
                      onRemove={() => handleRemoveIntegration(integration)}
                      onSaveConfig={(values) => handleSaveIntegrationConfig(integration, values)}
                      onCancelPending={() => closeRow(integration)}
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
        {copyIntegrationMutation.error !== null && (
          <FieldError>{copyIntegrationMutation.error.message}</FieldError>
        )}
      </section>
    </>
  );
}
