import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { IntegrationKind, IntegrationSummary, ProfileDetail } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import {
  integrationFieldKey,
  integrationKey,
  validateIntegrationFields,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";
import { getIntegrationSetupState } from "../../lib/integration-steps.ts";
import { addStarter, startersQueryOptions } from "../../lib/queries.ts";
import { IntegrationSecretInlineCard } from "../auth-setup/inline-cards.tsx";
import { CliAuthFlowPanel } from "../cli-setup/cli-auth-flow-panel.tsx";
import { isCliInstalling, type CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import { IntegrationIcon } from "../integration-icons.tsx";
import { IntegrationConfigFields } from "../integration-setup/integration-config-fields.tsx";
import { useIntegrationSetupState } from "../integration-setup/use-integration-setup-state.ts";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import { CenteredSpinner, setupToastId, useSetupCompletion, WizardShell } from "./wizard-shell.tsx";

type SetupState = ReturnType<typeof getIntegrationSetupState>;

function findIntegration(
  integrations: readonly IntegrationSummary[],
  integrationKind: IntegrationKind,
  id: string,
): IntegrationSummary | undefined {
  return integrations.find(
    (integration) => integration.kind === integrationKind && integration.id === id,
  );
}

function setupStatusBadge(
  state: SetupState,
  readiness: IntegrationReadiness | undefined,
  installRunner: CliInstallRunner,
): ReactNode {
  switch (state.kind) {
    case "loading":
      return null;
    case "ready":
      return <StatusBadge status="success">Ready</StatusBadge>;
    case "in-progress":
      break;
    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }

  const current = state.current;

  switch (current.kind) {
    case "config":
      return <StatusBadge status="attention">Not added</StatusBadge>;
    case "secret":
      return <StatusBadge status="attention">Needs {current.secret.key}</StatusBadge>;
    case "cli-install": {
      const cliId = readiness?.cliEntry?.integrationId;

      if (cliId !== undefined && isCliInstalling(installRunner, cliId)) {
        return <StatusBadge status="pending">Installing…</StatusBadge>;
      }

      return installRunner.jobs[cliId ?? ""]?.status === "failed" ? (
        <StatusBadge status="error">Install failed</StatusBadge>
      ) : (
        <StatusBadge status="attention">Not installed</StatusBadge>
      );
    }
    case "cli-auth":
      return <StatusBadge status="attention">Needs sign-in</StatusBadge>;
    default: {
      const exhaustive: never = current;

      return exhaustive;
    }
  }
}

export function IntegrationWizard({
  profile,
  integrationKind,
  id,
  onBack,
}: {
  profile: ProfileDetail;
  integrationKind: IntegrationKind;
  id: string;
  onBack: () => void;
}) {
  const applyUpdate = useApplyProfileUpdate();
  const startersQuery = useQuery(startersQueryOptions);
  const addedIntegration = findIntegration(profile.integrations, integrationKind, id);
  const starter = findIntegration(
    (startersQuery.data?.starters ?? []).flatMap((entry) => (entry.kind === "mcp" ? [] : [entry])),
    integrationKind,
    id,
  );
  const integration = addedIntegration ?? starter;
  const added = addedIntegration !== undefined;
  const setup = useIntegrationSetupState({
    profileId: profile.id,
    integrations: integration === undefined ? [] : [integration],
  });
  const savedConfig = profile.config.integrationConfig[id] ?? {};
  const [values, setValues] = useState<Record<string, string>>(savedConfig);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const readiness =
    integration === undefined ? undefined : setup.readinessByKey.get(integrationKey(integration));
  const state =
    integration === undefined
      ? undefined
      : getIntegrationSetupState({
          integration,
          added,
          readiness,
          integrationConfig: profile.config.integrationConfig,
        });

  const saveMutation = useMutation({
    mutationFn: async (config: Record<string, string>) =>
      added
        ? unwrapJson(
            await appClient.profiles[":profileId"].$patch({
              param: { profileId: profile.id },
              json: { integrationConfig: { [id]: config } },
            }),
          )
        : addStarter({ profileId: profile.id, starterId: id, config }),
    onSuccess: (data) => {
      applyUpdate(data);

      if (integration !== undefined) {
        toast.add({
          id: setupToastId(integrationKey(integration)),
          type: "success",
          title: added ? `Saved ${integration.name} settings` : `Added ${integration.name}`,
        });
      }

      if (added) {
        onBack();
      }
    },
  });

  useSetupCompletion(
    state === undefined || state.kind === "loading" ? undefined : state.kind === "ready",
    () => {
      if (integration !== undefined) {
        toast.add({
          id: setupToastId(integrationKey(integration)),
          type: "success",
          title: `${integration.name} is ready`,
        });
      }

      onBack();
    },
  );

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

  const formId = `integration-config-${integration.id}`;
  const showConfig = !added || integration.configFields.length > 0;
  const configDirty = integration.configFields.some(
    (field) => (values[field.key] ?? "") !== (savedConfig[field.key] ?? ""),
  );
  const steps = state.kind === "loading" ? [] : state.steps;
  const missingSecrets = steps.flatMap((entry) =>
    entry.step.kind === "secret" && !entry.done ? [entry.step.secret] : [],
  );
  const cliEntry = readiness?.cliEntry;
  const cliInstallDone = steps.some((entry) => entry.step.kind === "cli-install" && entry.done);
  const showCli =
    added && cliEntry !== undefined && (!cliInstallDone || integration.cli?.hasAuth === true);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const validation = validateIntegrationFields(integration, {
      ...profile.config.integrationConfig,
      [integration.id]: values,
    });

    if (!validation.ok) {
      setFieldErrors(validation.errors);

      return;
    }

    setFieldErrors({});
    saveMutation.mutate(validation.values ?? {});
  };

  const primaryAction =
    !added || configDirty ? (
      <Button type="submit" form={formId} size="sm" disabled={saveMutation.isPending}>
        {saveMutation.isPending ? "Saving…" : added ? "Save changes" : `Add ${integration.name}`}
      </Button>
    ) : (
      <Button type="button" size="sm" onClick={onBack}>
        Done
      </Button>
    );

  return (
    <WizardShell
      icon={<IntegrationIcon integration={integration} />}
      title={added ? integration.name : `Add ${integration.name}`}
      status={setupStatusBadge(state, readiness, setup.installRunner)}
      description="Settings and sign-ins here apply to this profile only."
      onBack={onBack}
      footer={primaryAction}
    >
      {integration.setupNote !== undefined && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {integration.setupNote}
        </p>
      )}
      {setup.statusError !== null && <FieldError>{setup.statusError.message}</FieldError>}
      {state.kind === "loading" ? (
        <CenteredSpinner />
      ) : (
        <div className="flex flex-col gap-5 [&>*+*]:border-t [&>*+*]:pt-5">
          {showConfig && (
            <form id={formId} onSubmit={handleSubmit} className="space-y-3">
              {integration.configFields.length > 0 ? (
                <IntegrationConfigFields
                  idPrefix={`profile-${profile.id}`}
                  checkTarget={
                    added ? { kind: "profile", profileId: profile.id } : { kind: "starter" }
                  }
                  integration={integration}
                  values={values}
                  fieldErrors={fieldErrors}
                  canTestConnection={readiness?.needsBinaryInstall !== true}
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
            </form>
          )}
          {added &&
            missingSecrets.map((secret) => (
              <IntegrationSecretInlineCard
                key={secret.key}
                profileId={profile.id}
                secret={secret}
                integrationConfig={profile.config.integrationConfig}
                isConfigured={false}
              />
            ))}
          {showCli && (
            <CliAuthFlowPanel
              profileId={profile.id}
              entry={cliEntry}
              installRunner={setup.installRunner}
              showStatusBadge={false}
            />
          )}
        </div>
      )}
    </WizardShell>
  );
}
