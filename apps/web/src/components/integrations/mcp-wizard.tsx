import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  entryNameSchema,
  mcpServerSchema,
  type EntryName,
  type InstalledIntegration,
  type McpElicitationPolicy,
  type McpServer,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { Switch } from "@tetherbox/ui/components/switch";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { integrationsQueryOptions, invalidateIntegrations } from "../../lib/queries.ts";
import {
  McpConnectForm,
  useMcpConnection,
  type InstalledMcpServer,
  useMcpDisconnect,
} from "../auth-setup/mcp-connect-form.tsx";
import { CenteredSpinner } from "../centered-spinner.tsx";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";
import { McpAuthKindSelect } from "../auth-setup/mcp-auth-kind-select.tsx";
import { McpServerIcon, useMcpStarters } from "./mcp-server-info.tsx";
import { WizardShell } from "./wizard-shell.tsx";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

export function CustomMcpWizard({
  installed,
  onCreated,
}: {
  installed: readonly InstalledIntegration[];
  onCreated: (name: EntryName) => void;
}) {
  const queryClient = useQueryClient();
  const starters = useMcpStarters();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [authKind, setAuthKind] = useState<"oauth" | "api-key">("oauth");
  const [validationError, setValidationError] = useState<string | null>(null);
  const takenNames = new Set<string>([
    ...installed.flatMap((entry) => (entry.kind === "mcp" ? [entry.name] : [])),
    ...starters.map((starter) => starter.id),
  ]);

  const mutation = useMutation({
    mutationFn: async (input: { name: EntryName; server: McpServer }) =>
      unwrapJson(
        await appClient.integrations.mcp[":name"].$put({
          param: { name: input.name },
          json: input.server,
        }),
      ),
    onSuccess: (data, input) => {
      queryClient.setQueryData(integrationsQueryOptions.queryKey, data);
      invalidateIntegrations(queryClient);
      onCreated(input.name);
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const parsedName = entryNameSchema.safeParse(name.trim().toLowerCase());
    const parsedServer = mcpServerSchema.safeParse({ url: url.trim(), auth: { kind: authKind } });

    if (!parsedName.success) {
      setValidationError("Name it with lowercase letters, numbers, and hyphens.");

      return;
    }

    if (takenNames.has(parsedName.data)) {
      setValidationError(`${parsedName.data} is already an MCP server name here. Pick another.`);

      return;
    }

    if (!parsedServer.success) {
      setValidationError(parsedServer.error.issues[0]?.message ?? "Enter an https:// server URL.");

      return;
    }

    setValidationError(null);
    mutation.mutate({ name: parsedName.data, server: parsedServer.data });
  };

  return (
    <WizardShell
      icon={
        <LogoTile size="sm">
          <McpServerIcon starter={undefined} />
        </LogoTile>
      }
      title="Add a remote MCP server"
      description="The daemon keeps the server's token or API key. Agent runs reach the server through the secret proxy, so the credential never reaches the agent."
      footer={
        <Button type="submit" form="custom-mcp-form" size="sm" disabled={mutation.isPending}>
          {mutation.isPending ? "Adding…" : "Add server"}
        </Button>
      }
    >
      <form id="custom-mcp-form" onSubmit={handleSubmit} className="space-y-3">
        <Field>
          <FieldLabel htmlFor="custom-mcp-name">Name</FieldLabel>
          <Input
            id="custom-mcp-name"
            placeholder="linear"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="custom-mcp-url">Server URL</FieldLabel>
          <Input
            id="custom-mcp-url"
            placeholder="https://mcp.example.com/mcp"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            required
          />
          <FieldDescription>
            A streamable HTTP endpoint. SSE-only and stdio servers are not supported.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="custom-mcp-auth">Authentication</FieldLabel>
          <McpAuthKindSelect id="custom-mcp-auth" value={authKind} onChange={setAuthKind} />
        </Field>
        {validationError !== null && <FieldError>{validationError}</FieldError>}
        {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
      </form>
    </WizardShell>
  );
}

export function McpConnectionGroup({
  entry,
  connection,
}: {
  entry: InstalledMcpServer;
  connection: ReturnType<typeof useMcpConnection>;
}) {
  return (
    <SettingGroup title="Connection">
      {connection.loaded ? (
        connection.connected ? (
          <DisconnectMcp entry={entry} />
        ) : (
          <div className="px-4 py-3.5">
            <McpConnectForm name={entry.name} server={entry.server} />
          </div>
        )
      ) : connection.error !== null ? (
        <div className="px-4 py-4 text-xs text-destructive">{connection.error.message}</div>
      ) : (
        <CenteredSpinner />
      )}
    </SettingGroup>
  );
}

function DisconnectMcp({ entry }: { entry: InstalledMcpServer }) {
  const mutation = useMcpDisconnect(entry);

  return (
    <div>
      <SettingRow
        title="Connected"
        control={
          <Button
            size="sm"
            variant="destructive-outline"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            Disconnect
          </Button>
        }
      />
      {mutation.error !== null && (
        <FieldError className="px-4 pb-3.5">{mutation.error.message}</FieldError>
      )}
    </div>
  );
}

export function McpElicitationPolicyGroup({ entry }: { entry: InstalledMcpServer }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (policy: McpElicitationPolicy) =>
      unwrapJson(
        await appClient.integrations.mcp[":name"]["elicitation-policy"].$put({
          param: { name: entry.name },
          json: { policy },
        }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(integrationsQueryOptions.queryKey, data);
      invalidateIntegrations(queryClient);
    },
  });

  const alwaysAllow = entry.elicitationPolicy === "always_allow";

  return (
    <SettingGroup
      title="Approvals"
      description="Control how Tetherbox handles approval prompts from this server."
    >
      <div>
        <SettingRow
          title="Always allow approvals"
          description="Automatically approve confirmation prompts from this server. Forms that ask for information still prompt you. Untrusted content can trigger actions without confirmation when enabled."
          control={
            <Switch
              checked={alwaysAllow}
              disabled={mutation.isPending}
              aria-label={`Always allow approvals for ${entry.name}`}
              onCheckedChange={(checked) => mutation.mutate(checked ? "always_allow" : "ask")}
            />
          }
        />
        {mutation.error !== null && (
          <FieldError className="px-4 pb-3.5">{mutation.error.message}</FieldError>
        )}
      </div>
    </SettingGroup>
  );
}
