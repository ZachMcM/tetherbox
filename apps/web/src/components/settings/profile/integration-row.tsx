import { useState, type FormEvent } from "react";
import type {
  OAuthPresetSummary,
  OAuthStatusEntry,
  ProfileDetail,
  IntegrationConfig,
  IntegrationSummary,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { isCliInstalling, type CliInstallRunner } from "../../cli-setup/use-cli-install-runner.ts";
import { IntegrationBadges } from "../../integration-setup/integration-badges.tsx";
import { IntegrationConfigFields } from "../../integration-setup/integration-config-fields.tsx";
import { IntegrationVmSetupPanels } from "../../integration-setup/integration-vm-setup-panels.tsx";
import {
  integrationFieldKey,
  integrationHasSetup,
  validateIntegrationFields,
  type IntegrationReadiness,
} from "../../../lib/integration-readiness.ts";
import { IntegrationIcon } from "../../integration-icons.tsx";
import { ExpandableRow, RemoveRowButton } from "../shared.tsx";
import { integrationStatusBadge } from "./integration-status-badge.tsx";

export function IntegrationRow({
  profile,
  integration,
  readiness,
  oauthPresets,
  oauthLogins,
  installRunner,
  expanded,
  pendingAdd,
  busy,
  onToggleExpand,
  onRemove,
  onSaveConfig,
  onCancelPending,
}: {
  profile: ProfileDetail;
  integration: IntegrationSummary;
  readiness: IntegrationReadiness | undefined;
  oauthPresets: readonly OAuthPresetSummary[];
  oauthLogins: readonly OAuthStatusEntry[];
  installRunner: CliInstallRunner;
  expanded: boolean;
  pendingAdd: boolean;
  busy: boolean;
  onToggleExpand: () => void;
  onRemove?: (() => void) | undefined;
  onSaveConfig: (values: Record<string, string>) => Promise<void>;
  onCancelPending?: (() => void) | undefined;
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
    pendingAdd ||
    integration.configFields.some(
      (field) => (draftFields[field.key] ?? "").trim() !== (savedFields[field.key] ?? ""),
    );
  const hasDetailContent = integrationHasSetup(integration);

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
    <ExpandableRow
      icon={<IntegrationIcon integration={integration} />}
      title={integration.name}
      badges={<IntegrationBadges integration={integration} />}
      expanded={expanded}
      onToggle={hasDetailContent ? onToggleExpand : undefined}
      actions={
        <>
          {integrationStatusBadge(
            integration,
            !pendingAdd,
            readiness,
            profile.config.integrationConfig,
            installStatus,
          )}
          {onRemove !== undefined && (
            <RemoveRowButton
              label={`Remove ${integration.name} from profile`}
              disabled={busy}
              onClick={() => {
                resetDraft();
                onRemove();
              }}
            />
          )}
        </>
      }
    >
      {hasConfigFields && (
        <form onSubmit={(event) => void handleConfigSubmit(event)} className="space-y-2.5">
          <IntegrationConfigFields
            idPrefix={`profile-${profile.id}`}
            checkTarget={
              pendingAdd ? { kind: "starter" } : { kind: "profile", profileId: profile.id }
            }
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
              {pendingAdd && onCancelPending !== undefined && (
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
                  : pendingAdd
                    ? `Add ${integration.name}`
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
      />
    </ExpandableRow>
  );
}
