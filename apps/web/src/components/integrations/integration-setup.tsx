import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  integrationKey,
  ownedSecretKeys,
  type IntegrationConfig,
  type IntegrationSummary,
  type SecretKey,
} from "@tetherbox/core/app";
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
import { IntegrationOAuthCard } from "../auth-setup/integration-oauth-card.tsx";
import { CliAuthFlowPanel } from "../cli-setup/cli-auth-flow-panel.tsx";
import type { CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import { IntegrationConfigFields } from "../integration-setup/integration-config-fields.tsx";
import { SettingGroup } from "../settings/shared.tsx";
import { CenteredSpinner } from "../centered-spinner.tsx";
import type { useIntegrationSetupState } from "./installed-integration.tsx";
import { findMcpStarter, useMcpStarters } from "./mcp-server-info.tsx";
import { McpConnectionGroup, McpElicitationPolicyGroup } from "./mcp-wizard.tsx";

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
  const idPrefix = useId();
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
    onSuccess: (data) => {
      queryClient.setQueryData(integrationsQueryOptions.queryKey, data);
      setDraft(null);
      invalidateIntegrations(queryClient);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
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
          idPrefix={idPrefix}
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

function FileIntegrationSetup({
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
  const installed = useQuery(integrationsQueryOptions).data?.integrations ?? [];
  const otherOwners = (key: SecretKey) =>
    installed.flatMap((entry) =>
      entry.kind !== "mcp" &&
      integrationKey(entry.integration) !== integrationKey(integration) &&
      ownedSecretKeys(entry.integration).includes(key)
        ? [entry.integration.name]
        : [],
    );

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
            integration.secrets.map((secret) => {
              const isSet = !readiness.missingSecrets.some((item) => item.key === secret.key);
              const sharedWith = otherOwners(secret.key);

              return secret.kind === "oauth" ? (
                <IntegrationOAuthCard
                  key={secret.key}
                  owner={integration}
                  secret={secret}
                  isConnected={isSet}
                  sharedWith={sharedWith}
                />
              ) : (
                <IntegrationSecretInlineCard
                  key={secret.key}
                  secret={secret}
                  integrationConfig={config}
                  isConfigured={isSet}
                  sharedWith={sharedWith}
                />
              );
            })
          )}
        </SettingGroup>
      )}
      {integration.configFields.length === 0 &&
        integration.hasConnectionCheck &&
        readiness.isStatusLoaded &&
        readiness.missingSecrets.length === 0 && (
          <SettingGroup title="Connection">
            <div className="px-4 py-3.5">
              <IntegrationConfigFields
                integration={integration}
                idPrefix={integration.id}
                checkTarget={{ kind: "installed" }}
                values={{}}
                fieldErrors={{}}
                canTestConnection={!readiness.needsBinaryInstall}
                onChange={() => {}}
              />
            </div>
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

export function IntegrationSetupPanel({
  setup,
  config,
  installRunner,
}: {
  setup: ReturnType<typeof useIntegrationSetupState>;
  config: IntegrationConfig;
  installRunner: CliInstallRunner;
}) {
  const starters = useMcpStarters();
  let note: string | undefined;
  let body;

  switch (setup.kind) {
    case "mcp": {
      const { entry, connection } = setup;
      const starter = findMcpStarter(starters, entry.name);

      if (starter?.url.kind === "prompt" || starter?.url.url === entry.server.url) {
        note = starter.setupNote;
      }

      body = (
        <div className="space-y-6">
          <McpConnectionGroup entry={entry} connection={connection} />
          <McpElicitationPolicyGroup key={entry.name} entry={entry} />
        </div>
      );
      break;
    }
    case "file":
      note = setup.integration.setupNote;
      body = <FileIntegrationSetup {...setup} config={config} installRunner={installRunner} />;
      break;
    default: {
      const exhaustive: never = setup;

      return exhaustive;
    }
  }

  return (
    <div className="space-y-3">
      {note !== undefined && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{note}</p>
      )}
      {body}
    </div>
  );
}
