import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  MCP_STARTER_URL_KEY,
  resolveMcpStarterServer,
  type StarterSummary,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import {
  starterNeedsConfigToAdd,
  validateIntegrationFields,
} from "../../lib/integration-readiness.ts";
import {
  installStarter,
  integrationsQueryOptions,
  invalidateIntegrations,
} from "../../lib/queries.ts";
import { IntegrationIcon } from "../integration-icons.tsx";
import { IntegrationConfigFields } from "../integration-setup/integration-config-fields.tsx";
import { McpStarterUrlField } from "../integration-setup/mcp-starter-url-field.tsx";
import { integrationParams, starterRef } from "./installed-integration.tsx";
import { IntegrationDialog } from "./integration-dialog.tsx";
import { WizardShell } from "./wizard-shell.tsx";

export function InstallStarter({
  starter,
  primary = false,
}: {
  starter: StarterSummary;
  primary?: boolean;
}) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: (config: Record<string, string>) =>
      installStarter({ starterId: starter.id, config }),
    onSuccess: (data) => {
      client.setQueryData(integrationsQueryOptions.queryKey, data);
      invalidateIntegrations(client);
      setOpen(false);
      void navigate({
        to: "/integrations/$kind/$id",
        params: integrationParams(starterRef(starter)),
      });
    },
  });

  return (
    <>
      <Button
        size="sm"
        variant={primary ? "default" : "outline"}
        disabled={mutation.isPending}
        onClick={() => {
          if (starterNeedsConfigToAdd(starter)) {
            mutation.reset();
            setOpen(true);
          } else mutation.mutate({});
        }}
      >
        {mutation.isPending && <Spinner data-icon="inline-start" />}Install
      </Button>
      {!open && mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
      <IntegrationDialog open={open} onClose={() => setOpen(false)}>
        {open && (
          <InstallForm
            starter={starter}
            pending={mutation.isPending}
            error={mutation.error}
            onInstall={mutation.mutate}
          />
        )}
      </IntegrationDialog>
    </>
  );
}

function InstallForm({
  starter,
  pending,
  error,
  onInstall,
}: {
  starter: StarterSummary;
  pending: boolean;
  error: Error | null;
  onInstall: (values: Record<string, string>) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const url = values[MCP_STARTER_URL_KEY] ?? "";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;

    if (starter.kind === "mcp") {
      const result = resolveMcpStarterServer(starter, values);

      if (!result.ok) {
        setErrors(result.errors);

        return;
      }

      onInstall({ [MCP_STARTER_URL_KEY]: result.server.url });
    } else {
      const result = validateIntegrationFields(starter, { [starter.id]: values });

      if (!result.ok) {
        setErrors(result.errors);

        return;
      }

      onInstall(result.values ?? {});
    }
  };

  return (
    <WizardShell
      icon={<IntegrationIcon integration={starter} />}
      title={`Install ${starter.name}`}
      footer={
        <Button type="submit" form="install-starter" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}Install {starter.name}
        </Button>
      }
    >
      <form id="install-starter" className="space-y-3" onSubmit={submit}>
        {starter.kind === "mcp" ? (
          starter.url.kind === "prompt" && (
            <McpStarterUrlField
              id="starter-url"
              url={starter.url}
              value={url}
              error={errors[MCP_STARTER_URL_KEY]}
              onChange={(next) => {
                setErrors({});
                setValues({ [MCP_STARTER_URL_KEY]: next });
              }}
            />
          )
        ) : (
          <IntegrationConfigFields
            idPrefix="starter"
            canTestConnection
            checkTarget={{ kind: "starter" }}
            integration={starter}
            values={values}
            fieldErrors={errors}
            onChange={(key, value) => {
              setErrors({});
              setValues({ ...values, [key]: value });
            }}
          />
        )}
        {error !== null && <FieldError>{error.message}</FieldError>}
      </form>
    </WizardShell>
  );
}
