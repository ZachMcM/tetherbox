import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type {
  IntegrationKind,
  IntegrationSummary,
  OAuthPresetSummary,
  OAuthStatusEntry,
  ProfileDetail,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { findPresetLogin } from "../../lib/auth-status.ts";
import {
  integrationFieldKey,
  integrationKey,
  validateIntegrationFields,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";
import {
  getIntegrationSetupState,
  setupStepKey,
  type IntegrationSetupStep,
} from "../../lib/integration-steps.ts";
import { addStarter, startersQueryOptions } from "../../lib/queries.ts";
import { IntegrationSecretInlineCard, OAuthPresetInlineCard } from "../auth-setup/inline-cards.tsx";
import { CliAuthFlowPanel } from "../cli-setup/cli-auth-flow-panel.tsx";
import type { CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import { IntegrationIcon } from "../integration-icons.tsx";
import { IntegrationConfigFields } from "../integration-setup/integration-config-fields.tsx";
import { useIntegrationSetupState } from "../integration-setup/use-integration-setup-state.ts";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import type { IntegrationFocus } from "./views.ts";
import {
  CenteredSpinner,
  setupToastId,
  stepPillSelect,
  useSetupCompletion,
  WizardShell,
} from "./wizard-shell.tsx";

function findIntegration(
  integrations: readonly IntegrationSummary[],
  integrationKind: IntegrationKind,
  id: string,
): IntegrationSummary | undefined {
  return integrations.find(
    (integration) => integration.kind === integrationKind && integration.id === id,
  );
}

function stepLabel(
  step: IntegrationSetupStep,
  integration: IntegrationSummary,
  oauthPresets: readonly OAuthPresetSummary[],
): string {
  switch (step.kind) {
    case "config":
      return integration.configFields.length > 0 ? "Settings" : "Add";
    case "secret":
      return step.secret.key;
    case "oauth":
      return oauthPresets.find((preset) => preset.id === step.preset)?.label ?? step.preset;
    case "cli-install":
      return `Install ${step.binary}`;
    case "cli-auth":
      return "Sign in";
    default: {
      const exhaustive: never = step;

      return exhaustive;
    }
  }
}

const FOCUSED_STEP_KEY: Record<IntegrationFocus, string> = {
  settings: setupStepKey({ kind: "config" }),
  "sign-in": setupStepKey({ kind: "cli-auth" }),
};

export function IntegrationWizard({
  profile,
  integrationKind,
  id,
  focus,
  onBack,
  onAddAnother,
  onComplete,
}: {
  profile: ProfileDetail;
  integrationKind: IntegrationKind;
  id: string;
  focus?: IntegrationFocus | undefined;
  onBack: () => void;
  onAddAnother: () => void;
  onComplete?: (() => void) | undefined;
}) {
  const startersQuery = useQuery(startersQueryOptions);
  const addedIntegration = findIntegration(profile.integrations, integrationKind, id);
  const starter = findIntegration(
    (startersQuery.data?.starters ?? []).flatMap((entry) => (entry.kind === "mcp" ? [] : [entry])),
    integrationKind,
    id,
  );
  const integration = addedIntegration ?? starter;
  const setup = useIntegrationSetupState({
    profileId: profile.id,
    integrations: integration === undefined ? [] : [integration],
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(
    focus === undefined ? null : FOCUSED_STEP_KEY[focus],
  );
  const readiness =
    integration === undefined ? undefined : setup.readinessByKey.get(integrationKey(integration));
  const state =
    integration === undefined
      ? undefined
      : getIntegrationSetupState({
          integration,
          added: addedIntegration !== undefined,
          readiness,
          integrationConfig: profile.config.integrationConfig,
        });

  const setupComplete =
    state === undefined || state.kind === "loading" ? undefined : state.kind === "ready";

  useSetupCompletion(setupComplete, () => {
    if (integration !== undefined) {
      toast.add({
        id: setupToastId(integrationKey(integration)),
        type: "success",
        title: `${integration.name} is ready`,
      });
    }

    onComplete?.();
  });

  if (integration === undefined || state === undefined) {
    return (
      <WizardShell icon={null} title="Integration not found" onBack={onBack}>
        {startersQuery.isPending ? (
          <Spinner className="size-4 text-muted-foreground" />
        ) : (
          <p className="text-sm text-muted-foreground">
            This profile has no {integrationKind} named {id}, and no starter has that name.
          </p>
        )}
      </WizardShell>
    );
  }

  const added = addedIntegration !== undefined;
  const steps = state.kind === "loading" ? [] : state.steps;
  const selected = steps.find((entry) => setupStepKey(entry.step) === selectedKey);
  const shown =
    selected ?? (state.kind === "in-progress" ? { step: state.current, done: false } : undefined);
  const shownKey = shown === undefined ? undefined : setupStepKey(shown.step);
  const currentKey = state.kind === "in-progress" ? setupStepKey(state.current) : undefined;

  return (
    <WizardShell
      icon={<IntegrationIcon integration={integration} />}
      title={added ? integration.name : `Add ${integration.name}`}
      onBack={onBack}
      steps={steps.map((entry) => {
        const key = setupStepKey(entry.step);

        return {
          key,
          label: stepLabel(entry.step, integration, setup.oauthPresets),
          done: entry.done,
          active: key === shownKey,
          onSelect: stepPillSelect({
            key,
            isCurrent: key === currentKey,
            isPinned: key === selectedKey,
            done: entry.done,
            setSelected: setSelectedKey,
          }),
        };
      })}
      footer={
        state.kind === "ready" ? (
          <>
            <Button type="button" variant="outline" onClick={onAddAnother}>
              Add another
            </Button>
            <Button type="button" onClick={onBack}>
              Done
            </Button>
          </>
        ) : (
          <Button type="button" variant="ghost" onClick={onBack}>
            Finish later
          </Button>
        )
      }
    >
      {integration.setupNote !== undefined && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {integration.setupNote}
        </p>
      )}
      {setup.statusError !== null && <FieldError>{setup.statusError.message}</FieldError>}
      {state.kind === "loading" ? (
        <CenteredSpinner />
      ) : shown === undefined ? (
        <p className="text-sm text-muted-foreground">
          {integration.name} is ready. Agent runs in this profile can use it.
          {steps.length > 0 && " Pick a step above to review or change it."}
        </p>
      ) : (
        <IntegrationStepBody
          key={shownKey}
          profile={profile}
          integration={integration}
          added={added}
          step={shown.step}
          done={shown.done}
          readiness={readiness}
          oauthPresets={setup.oauthPresets}
          oauthLogins={setup.oauthLogins}
          installRunner={setup.installRunner}
          onSaved={() => {
            if (state.kind === "ready") {
              onBack();
            } else {
              setSelectedKey(null);
            }
          }}
        />
      )}
    </WizardShell>
  );
}

function IntegrationStepBody({
  profile,
  integration,
  added,
  step,
  done,
  readiness,
  oauthPresets,
  oauthLogins,
  installRunner,
  onSaved,
}: {
  profile: ProfileDetail;
  integration: IntegrationSummary;
  added: boolean;
  step: IntegrationSetupStep;
  done: boolean;
  readiness: IntegrationReadiness | undefined;
  oauthPresets: readonly OAuthPresetSummary[];
  oauthLogins: readonly OAuthStatusEntry[];
  installRunner: CliInstallRunner;
  onSaved: () => void;
}) {
  switch (step.kind) {
    case "config":
      return (
        <IntegrationConfigStep
          profile={profile}
          integration={integration}
          added={added}
          canTestConnection={readiness?.needsBinaryInstall !== true}
          onSaved={onSaved}
        />
      );
    case "secret":
      return (
        <IntegrationSecretInlineCard
          profileId={profile.id}
          secret={step.secret}
          integrationConfig={profile.config.integrationConfig}
          isConfigured={done}
        />
      );
    case "oauth": {
      const preset = oauthPresets.find((entry) => entry.id === step.preset);

      return preset === undefined ? (
        <Spinner className="size-4 text-muted-foreground" />
      ) : (
        <OAuthPresetInlineCard
          profileId={profile.id}
          preset={preset}
          activeLogin={findPresetLogin(oauthLogins, step.preset)}
        />
      );
    }
    case "cli-install":
    case "cli-auth":
      return readiness?.cliEntry === undefined ? (
        <p className="text-sm text-muted-foreground">Add {integration.name} first.</p>
      ) : (
        <div className="space-y-2.5">
          <CliAuthFlowPanel
            profileId={profile.id}
            entry={readiness.cliEntry}
            installRunner={installRunner}
          />
          {step.kind === "cli-install" && !done && (
            <p className="text-xs text-muted-foreground">
              The install keeps running if you close this. Come back to sign in when it finishes.
            </p>
          )}
        </div>
      );
    default: {
      const exhaustive: never = step;

      return exhaustive;
    }
  }
}

function IntegrationConfigStep({
  profile,
  integration,
  added,
  canTestConnection,
  onSaved,
}: {
  profile: ProfileDetail;
  integration: IntegrationSummary;
  added: boolean;
  canTestConnection: boolean;
  onSaved: () => void;
}) {
  const applyUpdate = useApplyProfileUpdate();
  const integrationConfig = profile.config.integrationConfig;
  const [values, setValues] = useState<Record<string, string>>(
    () => integrationConfig[integration.id] ?? {},
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const saveMutation = useMutation({
    mutationFn: async (config: Record<string, string>) =>
      added
        ? unwrapJson(
            await appClient.profiles[":profileId"].$patch({
              param: { profileId: profile.id },
              json: { integrationConfig: { [integration.id]: config } },
            }),
          )
        : addStarter({ profileId: profile.id, starterId: integration.id, config }),
    onSuccess: (data) => {
      applyUpdate(data);
      toast.add({
        id: setupToastId(integrationKey(integration)),
        type: "success",
        title: added ? `Updated ${integration.name} settings` : `Added ${integration.name}`,
      });
      onSaved();
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const validation = validateIntegrationFields(integration, {
      ...integrationConfig,
      [integration.id]: values,
    });

    if (!validation.ok) {
      setFieldErrors(validation.errors);

      return;
    }

    setFieldErrors({});
    saveMutation.mutate(validation.values ?? {});
  };

  const submitLabel = added ? "Save settings" : `Add ${integration.name}`;

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {integration.configFields.length > 0 ? (
        <IntegrationConfigFields
          idPrefix={`profile-${profile.id}`}
          checkTarget={added ? { kind: "profile", profileId: profile.id } : { kind: "starter" }}
          integration={integration}
          values={values}
          fieldErrors={fieldErrors}
          canTestConnection={canTestConnection}
          onChange={(fieldKey, value) => {
            const { [integrationFieldKey(integration.id, fieldKey)]: _cleared, ...rest } =
              fieldErrors;

            setFieldErrors(rest);
            setValues((prev) => ({ ...prev, [fieldKey]: value }));
          }}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Adds a copy of {integration.name} to this profile. The agent can change its copy.
        </p>
      )}
      {saveMutation.error !== null && <FieldError>{saveMutation.error.message}</FieldError>}
      <div className="flex justify-end">
        <Button type="submit" disabled={saveMutation.isPending}>
          {saveMutation.isPending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}
