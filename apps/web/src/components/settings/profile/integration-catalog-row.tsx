import { useState, type FormEvent } from "react";
import type {
  OAuthPresetSummary,
  OAuthStatusEntry,
  ProfileDetail,
  IntegrationConfig,
  IntegrationSummary,
} from "@tetherbox/core/app";
import { ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { isCliInstalling, type CliInstallRunner } from "../../cli-setup/use-cli-install-runner.ts";
import { IntegrationBadges } from "../../integration-setup/integration-badges.tsx";
import { IntegrationConfigFields } from "../../integration-setup/integration-config-fields.tsx";
import { IntegrationVmSetupPanels } from "../../integration-setup/integration-vm-setup-panels.tsx";
import {
  integrationFieldKey,
  validateIntegrationFields,
  type IntegrationReadiness,
} from "../../../lib/integration-readiness.ts";
import { IntegrationIcon } from "../../integration-icons.tsx";
import { integrationStatusBadge } from "./integration-status-badge.tsx";

export function IntegrationCatalogRow({
  profile,
  integration,
  enabled,
  readiness,
  oauthPresets,
  oauthLogins,
  installRunner,
  expanded,
  pendingEnable,
  busy,
  updateAvailable,
  updating,
  onUpdate,
  onToggleExpand,
  onRemove,
  onSaveConfig,
  onCancelPending,
}: {
  profile: ProfileDetail;
  integration: IntegrationSummary;
  enabled: boolean;
  readiness: IntegrationReadiness | undefined;
  oauthPresets: readonly OAuthPresetSummary[];
  oauthLogins: readonly OAuthStatusEntry[];
  installRunner: CliInstallRunner;
  expanded: boolean;
  pendingEnable: boolean;
  busy: boolean;
  updateAvailable: boolean;
  updating: boolean;
  onUpdate: () => void;
  onToggleExpand: () => void;
  onRemove: () => void;
  onSaveConfig: (values: Record<string, string>) => Promise<void>;
  onCancelPending: () => void;
}) {
  const savedFields = profile.config.integrationConfig[integration.id] ?? {};
  const savedSignature = JSON.stringify(savedFields);
  const [draftState, setDraftState] = useState<{
    signature: string;
    values: Record<string, string>;
    errors: Record<string, string>;
  }>({ signature: savedSignature, values: savedFields, errors: {} });
  const [savingConfig, setSavingConfig] = useState(false);

  const isCurrentDraft = draftState.signature === savedSignature;
  const draftFields = isCurrentDraft ? draftState.values : savedFields;
  const fieldErrors = isCurrentDraft ? draftState.errors : {};

  const resetDraft = () => {
    setDraftState({ signature: savedSignature, values: savedFields, errors: {} });
  };

  const effectiveIntegrationConfig: IntegrationConfig = {
    ...profile.config.integrationConfig,
    [integration.id]: draftFields,
  };

  const cliId = readiness?.cliEntry?.integrationId;
  const installStatus =
    cliId === undefined
      ? undefined
      : isCliInstalling(installRunner, cliId)
        ? "running"
        : installRunner.jobs[cliId]?.status;

  const hasConfigFields = integration.configFields.length > 0;
  const configDirty =
    pendingEnable ||
    integration.configFields.some(
      (field) => (draftFields[field.key] ?? "").trim() !== (savedFields[field.key] ?? ""),
    );
  const hasDetailContent =
    hasConfigFields ||
    integration.secrets.length > 0 ||
    integration.oauthPreset !== undefined ||
    integration.mcpServer !== undefined ||
    integration.cli !== undefined ||
    integration.setupNote !== undefined;

  const handleConfigSubmit = async (event: FormEvent) => {
    event.preventDefault();

    const validation = validateIntegrationFields(integration, effectiveIntegrationConfig);

    if (!validation.ok) {
      setDraftState({
        signature: savedSignature,
        values: draftFields,
        errors: validation.errors,
      });

      return;
    }

    setDraftState({ signature: savedSignature, values: draftFields, errors: {} });
    setSavingConfig(true);

    try {
      await onSaveConfig(validation.values ?? {});
    } catch {
      // Mutation error is surfaced in the parent section.
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <button
          type="button"
          onClick={() => {
            if (hasDetailContent) {
              onToggleExpand();
            }
          }}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
        >
          {hasDetailContent ? (
            expanded ? (
              <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
            )
          ) : (
            <span className="size-3.5 shrink-0" />
          )}
          <IntegrationIcon integration={integration} />
          <span className="truncate text-sm font-medium">{integration.name}</span>
          <IntegrationBadges integration={integration} />
        </button>

        <div className="flex shrink-0 items-center gap-2.5">
          {updateAvailable && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={updating}
              onClick={onUpdate}
            >
              {updating ? "Updating…" : "Update"}
            </Button>
          )}
          {integrationStatusBadge(
            integration,
            enabled,
            readiness,
            profile.config.integrationConfig,
            installStatus,
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={busy}
            aria-label={`Remove ${integration.name} from profile`}
            title="Remove from profile"
            onClick={() => {
              resetDraft();
              onRemove();
            }}
          >
            <XIcon />
          </Button>
        </div>
      </div>

      {expanded && hasDetailContent && (
        <div className="space-y-4 border-t border-border/60 bg-muted/20 px-4 py-3.5">
          {hasConfigFields && (
            <form onSubmit={(event) => void handleConfigSubmit(event)} className="space-y-2.5">
              <IntegrationConfigFields
                idPrefix={`profile-${profile.id}`}
                integration={integration}
                values={draftFields}
                fieldErrors={fieldErrors}
                canTestConnection={!readiness?.needsBinaryInstall}
                onChange={(fieldKey, value) => {
                  const key = integrationFieldKey(integration.id, fieldKey);
                  const nextErrors = { ...fieldErrors };

                  delete nextErrors[key];
                  setDraftState({
                    signature: savedSignature,
                    values: { ...draftFields, [fieldKey]: value },
                    errors: nextErrors,
                  });
                }}
              />

              {configDirty && (
                <div className="flex justify-end gap-2 pt-1">
                  {pendingEnable && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={savingConfig}
                      onClick={() => {
                        resetDraft();
                        onCancelPending();
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                  <Button type="submit" size="xs" disabled={savingConfig || busy}>
                    {savingConfig
                      ? "Saving…"
                      : pendingEnable
                        ? `Enable ${integration.name}`
                        : "Save settings"}
                  </Button>
                </div>
              )}
            </form>
          )}

          <IntegrationVmSetupPanels
            profileId={profile.id}
            integration={integration}
            readiness={readiness}
            integrationConfig={effectiveIntegrationConfig}
            oauthPresets={oauthPresets}
            oauthLogins={oauthLogins}
            installRunner={installRunner}
            showAllClis
            showStatusBadges={false}
          />
        </div>
      )}
    </div>
  );
}
