import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { IntegrationConfig, IntegrationSummary } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { appClient, unwrapJson } from "../../lib/api.ts";
import {
  integrationFieldKey,
  validateIntegrationFields,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";
import { integrationsQueryOptions, invalidateIntegrations } from "../../lib/queries.ts";
import { IntegrationSecretInlineCard } from "../auth-setup/inline-cards.tsx";
import { CliAuthFlowPanel } from "../cli-setup/cli-auth-flow-panel.tsx";
import type { CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import { IntegrationConfigFields } from "../integration-setup/integration-config-fields.tsx";
import { SettingGroup } from "../settings/shared.tsx";
import { CenteredSpinner } from "../centered-spinner.tsx";

function ConfigurationForm({
  integration,
  config,
  canTest,
}: {
  integration: IntegrationSummary;
  config: IntegrationConfig;
  canTest: boolean;
}) {
  const queryClient = useQueryClient();
  const saved = config[integration.id] ?? {};
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const values = draft ?? saved;
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const dirty = integration.configFields.some(
    (field) => (values[field.key] ?? "") !== (saved[field.key] ?? ""),
  );
  const mutation = useMutation({
    mutationFn: async (next: Record<string, string>) =>
      unwrapJson(
        await appClient.integrations[":kind"][":name"].config.$patch({
          param: { kind: integration.kind, name: integration.id },
          json: { config: next },
        }),
      ),
    onSuccess: (result) => {
      queryClient.setQueryData(integrationsQueryOptions.queryKey, (current) =>
        current === undefined
          ? current
          : {
              ...current,
              config: { ...current.config, [integration.id]: result.config[integration.id] ?? {} },
            },
      );
      setDraft(null);
      invalidateIntegrations(queryClient);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || mutation.isPending) return;
    const parsed = validateIntegrationFields(integration, { [integration.id]: values });

    if (!parsed.ok) {
      setFieldErrors(parsed.errors);

      return;
    }

    setFieldErrors({});
    mutation.mutate(parsed.values ?? {});
  };

  return (
    <SettingGroup title="Configuration">
      <form onSubmit={submit} className="space-y-3 px-4 py-3.5">
        <IntegrationConfigFields
          integration={integration}
          idPrefix="integration"
          checkTarget={{ kind: "installed" }}
          values={values}
          fieldErrors={fieldErrors}
          canTestConnection={canTest}
          onChange={(key, value) => {
            const { [integrationFieldKey(integration.id, key)]: _cleared, ...rest } = fieldErrors;

            setFieldErrors(rest);
            setDraft({ ...values, [key]: value });
          }}
        />
        <Button type="submit" size="sm" disabled={!dirty || mutation.isPending}>
          Save changes
        </Button>
        {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
      </form>
    </SettingGroup>
  );
}

export function IntegrationWizard({
  integration,
  config,
  readiness,
  error,
  installRunner,
}: {
  integration: IntegrationSummary;
  config: IntegrationConfig;
  readiness: IntegrationReadiness;
  error: Error | null;
  installRunner: CliInstallRunner;
}) {
  return (
    <>
      {integration.configFields.length > 0 && (
        <ConfigurationForm
          integration={integration}
          config={config}
          canTest={!readiness.needsBinaryInstall}
        />
      )}
      {integration.secrets.length > 0 && (
        <SettingGroup title="Secrets">
          {error !== null ? (
            <div className="px-4 py-4 text-xs text-destructive">{error.message}</div>
          ) : !readiness.isStatusLoaded ? (
            <CenteredSpinner />
          ) : (
            integration.secrets.map((secret) => (
              <IntegrationSecretInlineCard
                key={secret.key}
                secret={secret}
                integrationConfig={config}
                isConfigured={!readiness.missingSecrets.some((item) => item.key === secret.key)}
              />
            ))
          )}
        </SettingGroup>
      )}
      {integration.cli !== undefined && (
        <SettingGroup title="CLI">
          {readiness.cliEntry !== undefined ? (
            <div className="px-4 py-3.5">
              <CliAuthFlowPanel entry={readiness.cliEntry} installRunner={installRunner} />
            </div>
          ) : error !== null ? (
            <div className="px-4 py-4 text-xs text-destructive">{error.message}</div>
          ) : !readiness.isStatusLoaded ? (
            <CenteredSpinner />
          ) : null}
        </SettingGroup>
      )}
    </>
  );
}
