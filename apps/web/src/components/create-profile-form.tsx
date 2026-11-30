import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  defaultBuddy,
  resolveMcpStarterServer,
  type Buddy as BuddyValue,
  type OAuthPresetSummary,
  type OAuthProviderId,
  type IntegrationConfig,
  type IntegrationSummary,
} from "@tetherbox/core/app";
import { RefreshCwIcon } from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { appClient, queryKeys, unwrapJson } from "../lib/api.ts";
import { startersQueryOptions } from "../lib/queries.ts";
import { McpConnectForm } from "./auth-setup/mcp-connect-form.tsx";
import {
  OAUTH_PROVIDER_LABELS,
  OAuthPresetCredentialsForm,
} from "./auth-setup/oauth-preset-forms.tsx";
import { BuddyPicker, BuddyTile } from "./buddy-picker.tsx";
import { CliInstallCard } from "./cli-setup/cli-install-card.tsx";
import {
  CustomMcpServerFields,
  type CustomMcpServer,
} from "./integration-setup/custom-mcp-server-fields.tsx";
import { StarterSelectionFields } from "./integration-setup/integration-selection-fields.tsx";
import { IntegrationSetupCard } from "./integration-setup/integration-setup-card.tsx";
import { IntegrationVmSetupPanels } from "./integration-setup/integration-vm-setup-panels.tsx";
import { useIntegrationSetupState } from "./integration-setup/use-integration-setup-state.ts";
import {
  countIncompleteVmItems,
  describeIntegrationAdditions,
  selectInstallEntries,
  integrationFieldKey,
  integrationKey,
  integrationNeedsSetupStep,
  validateSelectedStarterConfig,
} from "../lib/integration-readiness.ts";

export function CreateProfileForm({
  idPrefix,
  title,
  secondaryAction,
  renderHeader,
  renderFooter,
  onCreated,
}: {
  idPrefix: string;
  title: string;
  secondaryAction: ReactNode;
  renderHeader: (heading: { title: string; description: string }) => ReactNode;
  renderFooter: (actions: ReactNode) => ReactNode;
  onCreated: (profileId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [chosenBuddy, setChosenBuddy] = useState<BuddyValue | null>(null);
  const [selectedStarters, setSelectedStarters] = useState<string[]>([]);
  const [customMcpServers, setCustomMcpServers] = useState<CustomMcpServer[]>([]);
  const [integrationConfig, setIntegrationConfig] = useState<IntegrationConfig>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState<"select" | "prepare" | "connect">("select");
  const [createdProfileId, setCreatedProfileId] = useState<string | undefined>(undefined);
  const [prepareIntegrationIds, setPrepareIntegrationIds] = useState<string[]>([]);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const buddy = chosenBuddy ?? defaultBuddy(id.trim().toLowerCase() || "profile");

  const startersQuery = useQuery(startersQueryOptions);
  const starters = startersQuery.data?.starters ?? [];
  const integrationStarters = starters.flatMap((starter) =>
    starter.kind === "mcp" ? [] : [starter],
  );
  const mcpStarters = starters.flatMap((starter) => (starter.kind === "mcp" ? [starter] : []));
  const {
    oauthPresets,
    oauthLogins,
    readinessByKey,
    installRunner,
    isRefreshing,
    statusPending,
    statusError,
    refreshStatus,
  } = useIntegrationSetupState({
    profileId: createdProfileId,
    integrations: integrationStarters,
  });

  const selectedSet = new Set(selectedStarters);
  const selectedSummaries = integrationStarters.filter((starter) => selectedSet.has(starter.id));
  const mcpServersToConnect: CustomMcpServer[] = [
    ...mcpStarters.flatMap((starter) => {
      if (!selectedSet.has(starter.id)) {
        return [];
      }

      const resolved = resolveMcpStarterServer(starter, integrationConfig[starter.id] ?? {});

      return resolved.ok ? [{ name: starter.id, server: resolved.server }] : [];
    }),
    ...customMcpServers,
  ];
  const integrationsNeedingSetup = selectedSummaries.filter((integration) => {
    const readiness = readinessByKey.get(integrationKey(integration));

    return readiness !== undefined && integrationNeedsSetupStep(integration, readiness);
  });
  const integrationsNeedingCredentials = selectedSummaries.filter(
    (integration) =>
      integration.secrets.length > 0 ||
      integration.oauthPreset !== undefined ||
      integration.cli?.hasAuth === true,
  );
  const needsConnectStep =
    integrationsNeedingCredentials.length > 0 || mcpServersToConnect.length > 0;

  const mutation = useMutation({
    mutationFn: async (validatedConfig: IntegrationConfig) => {
      const trimmedId = id.trim();
      const response = await appClient.profiles.$post({
        json: {
          id: trimmedId.toLowerCase(),
          name: name.trim() || trimmedId,
          buddy,
          starters: selectedStarters,
          mcpServers: customMcpServers,
          integrationConfig: validatedConfig,
        },
      });

      return unwrapJson(response);
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.profiles });

      if (!needsConnectStep) {
        onCreated(data.profile.id);

        return;
      }

      setCreatedProfileId(data.profile.id);
      setStep("connect");
    },
  });

  const commitProfile = () => {
    const validation = validateSelectedStarterConfig(starters, selectedStarters, integrationConfig);

    if (!validation.ok) {
      setFieldErrors(validation.errors);

      return;
    }

    setFieldErrors({});
    mutation.mutate(validation.config);
  };

  const handleSelectSubmit = (event: FormEvent) => {
    event.preventDefault();

    const mcpValidation = validateSelectedStarterConfig(
      mcpStarters,
      selectedStarters,
      integrationConfig,
    );

    if (!mcpValidation.ok) {
      setFieldErrors(mcpValidation.errors);

      return;
    }

    if (integrationsNeedingSetup.length > 0) {
      setPrepareIntegrationIds(integrationsNeedingSetup.map((integration) => integration.id));
      setFieldErrors({});
      setStep("prepare");

      return;
    }

    commitProfile();
  };

  const updateIntegrationField = (integrationId: string, fieldKey: string, value: string) => {
    setIntegrationConfig((prev) => ({
      ...prev,
      [integrationId]: {
        ...prev[integrationId],
        [fieldKey]: value,
      },
    }));
    setFieldErrors((prev) => {
      const key = integrationFieldKey(integrationId, fieldKey);

      if (!(key in prev)) {
        return prev;
      }

      const next = { ...prev };

      delete next[key];

      return next;
    });
  };

  const prepareSummaries: IntegrationSummary[] = prepareIntegrationIds.flatMap((starterId) => {
    const found = integrationStarters.find((entry) => entry.id === starterId);

    return found !== undefined ? [found] : [];
  });

  const installEntries = selectInstallEntries(prepareSummaries, readinessByKey, installRunner);

  const configOrAuthIntegrations = prepareSummaries.filter((integration) => {
    const readiness = readinessByKey.get(integrationKey(integration));

    return (
      integration.configFields.length > 0 ||
      integration.secrets.length > 0 ||
      integration.oauthPreset !== undefined ||
      integration.cli?.hasAuth === true ||
      integration.setupNote !== undefined ||
      readiness?.cliEntry?.status.kind === "error"
    );
  });

  const groupsByProvider = new Map<
    OAuthProviderId,
    { provider: OAuthProviderId; preset: OAuthPresetSummary; integrationNames: string[] }
  >();

  for (const integration of configOrAuthIntegrations) {
    if (integration.oauthPreset === undefined) {
      continue;
    }

    const preset = oauthPresets.find((entry) => entry.id === integration.oauthPreset);

    if (preset === undefined || preset.hasClientCredentials) {
      continue;
    }

    const existing = groupsByProvider.get(preset.provider);

    if (existing !== undefined) {
      existing.integrationNames.push(integration.name);
    } else {
      groupsByProvider.set(preset.provider, {
        provider: preset.provider,
        preset,
        integrationNames: [integration.name],
      });
    }
  }

  const sharedOAuthCredentialsGroups = [...groupsByProvider.values()].filter(
    (group) => group.integrationNames.length >= 2,
  );

  const sharedOAuthProviders = new Set(sharedOAuthCredentialsGroups.map((group) => group.provider));

  const incompleteVmCount = countIncompleteVmItems(selectedSummaries, readinessByKey);
  const additionsSummary = describeIntegrationAdditions(selectedSummaries);
  const canContinue = !mutation.isPending && id.trim() !== "";
  const selectSubmitLabel =
    integrationsNeedingSetup.length > 0
      ? `Continue to setup (${integrationsNeedingSetup.length})`
      : "Create profile";
  const prepareSubmitLabel = needsConnectStep
    ? "Create and connect accounts"
    : incompleteVmCount === 0
      ? "Create profile"
      : `Create profile (${incompleteVmCount} skipped)`;
  const displayName = name.trim() || id.trim();

  if (step === "connect" && createdProfileId !== undefined) {
    return (
      <>
        {renderHeader({
          title: `Connect accounts for ${displayName}`,
          description:
            "These secrets and logins belong to this profile. Skip any you want to set up later from profile settings or chat.",
        })}

        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 pb-4">
            {statusError !== null && <FieldError>{statusError.message}</FieldError>}
            {mcpServersToConnect.map(({ name: serverName, server }) => (
              <div
                key={`mcp-${serverName}`}
                className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3"
              >
                <div className="text-sm font-semibold">{serverName} MCP server</div>
                <McpConnectForm profileId={createdProfileId} name={serverName} server={server} />
              </div>
            ))}
            {integrationsNeedingCredentials.map((integration) => (
              <div
                key={integrationKey(integration)}
                className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3"
              >
                <div className="text-sm font-semibold">{integration.name}</div>
                <IntegrationVmSetupPanels
                  profileId={createdProfileId}
                  integration={integration}
                  readiness={readinessByKey.get(integrationKey(integration))}
                  integrationConfig={integrationConfig}
                  oauthPresets={oauthPresets}
                  oauthLogins={oauthLogins}
                  installRunner={installRunner}
                />
              </div>
            ))}
          </div>
          {renderFooter(
            <Button type="button" onClick={() => onCreated(createdProfileId)}>
              Finish
            </Button>,
          )}
        </div>
      </>
    );
  }

  if (step === "select") {
    return (
      <>
        {renderHeader({
          title,
          description:
            "Creates a git-backed profile directory with the starters and MCP servers you pick. You can add more later in profile settings or by asking the agent.",
        })}
        <form onSubmit={handleSelectSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 pb-4">
            <div className="flex items-end gap-4">
              <BuddyTile buddy={buddy} />
              <div className="grid flex-1 grid-cols-2 gap-3">
                <Field>
                  <FieldLabel htmlFor={`${idPrefix}-id`}>Profile ID</FieldLabel>
                  <Input
                    id={`${idPrefix}-id`}
                    placeholder="work"
                    value={id}
                    onChange={(event) => setId(event.target.value)}
                    pattern="[A-Za-z0-9][A-Za-z0-9-]{0,62}"
                    title="Letters, numbers, and hyphens"
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${idPrefix}-name`}>Display name</FieldLabel>
                  <Input
                    id={`${idPrefix}-name`}
                    placeholder="Work"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
              </div>
            </div>

            <BuddyPicker value={buddy} onChange={setChosenBuddy} />

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium">Integrations</div>
                <span className="text-xs text-muted-foreground">
                  Green check means already ready on this VM
                </span>
              </div>
              {startersQuery.isPending ? (
                <div className="flex justify-center py-4">
                  <Spinner className="size-4 text-muted-foreground" />
                </div>
              ) : startersQuery.error !== null ? (
                <FieldError>{startersQuery.error.message}</FieldError>
              ) : (
                <StarterSelectionFields
                  idPrefix={idPrefix}
                  starters={starters}
                  selectedStarters={selectedStarters}
                  integrationConfig={integrationConfig}
                  fieldErrors={fieldErrors}
                  readinessByKey={readinessByKey}
                  mcpExtras={
                    <CustomMcpServerFields
                      idPrefix={idPrefix}
                      servers={customMcpServers}
                      takenNames={
                        new Set([
                          ...starters.flatMap((starter) =>
                            starter.kind === "mcp" ? [starter.id] : [],
                          ),
                          ...customMcpServers.map((entry) => entry.name),
                        ])
                      }
                      onChange={setCustomMcpServers}
                    />
                  }
                  onChange={(next) => {
                    setSelectedStarters(next.starters);
                    setIntegrationConfig(next.integrationConfig);
                    setFieldErrors({});
                  }}
                />
              )}
            </div>
            {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
          </div>
          {renderFooter(
            <>
              {secondaryAction}
              <Button type="submit" disabled={!canContinue}>
                {mutation.isPending ? "Creating…" : selectSubmitLabel}
              </Button>
            </>,
          )}
        </form>
      </>
    );
  }

  return (
    <>
      {renderHeader({
        title: `Set up ${displayName}`,
        description:
          "CLI binaries and OAuth app credentials are shared across the VM. Secrets and account connections belong to this profile and are set up after it is created.",
      })}

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 pb-4">
          {statusError !== null && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5">
              <FieldError>{statusError.message}</FieldError>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={refreshStatus}
                disabled={isRefreshing}
              >
                Retry
              </Button>
            </div>
          )}

          {statusPending &&
            installEntries.length === 0 &&
            configOrAuthIntegrations.length === 0 && (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                <Spinner className="size-4" />
                <span>Checking VM status…</span>
              </div>
            )}

          {installEntries.length > 0 && (
            <CliInstallCard entries={installEntries} runner={installRunner} />
          )}

          {sharedOAuthCredentialsGroups.map((group) => (
            <div key={group.provider} className="rounded-xl border border-border bg-card">
              <div className="px-3.5 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">
                    {OAUTH_PROVIDER_LABELS[group.provider]} OAuth app credentials
                  </span>
                  <Badge variant="attribute">VM-wide · once</Badge>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Shared by {group.integrationNames.join(", ")}.
                </p>
              </div>
              <div className="border-t border-border px-3.5 py-3">
                <OAuthPresetCredentialsForm preset={group.preset} />
              </div>
            </div>
          ))}

          {configOrAuthIntegrations.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Configure & authenticate
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    refreshStatus();
                    setRefreshNonce((prev) => prev + 1);
                  }}
                  disabled={isRefreshing}
                >
                  <RefreshCwIcon className="size-3.5" />
                  <span>Refresh status</span>
                </Button>
              </div>

              {configOrAuthIntegrations.map((integration) => {
                const readiness = readinessByKey.get(integrationKey(integration));

                if (readiness === undefined) {
                  return null;
                }

                return (
                  <IntegrationSetupCard
                    key={integrationKey(integration)}
                    idPrefix={idPrefix}
                    integration={integration}
                    readiness={readiness}
                    integrationConfig={integrationConfig}
                    fieldErrors={fieldErrors}
                    oauthPresets={oauthPresets}
                    oauthLogins={oauthLogins}
                    installRunner={installRunner}
                    sharedOAuthProviders={sharedOAuthProviders}
                    refreshNonce={refreshNonce}
                    onConfigChange={updateIntegrationField}
                  />
                );
              })}
            </div>
          )}

          {Object.keys(fieldErrors).length > 0 && (
            <FieldError>Fix the highlighted profile settings above before creating.</FieldError>
          )}
          {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
        </div>

        {renderFooter(
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{additionsSummary}</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => setStep("select")}
              >
                Back
              </Button>
              <Button type="button" disabled={mutation.isPending} onClick={commitProfile}>
                {mutation.isPending ? "Creating…" : prepareSubmitLabel}
              </Button>
            </div>
          </div>,
        )}
      </div>
    </>
  );
}
