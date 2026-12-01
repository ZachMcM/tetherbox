import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  entryNameSchema,
  MCP_STARTER_URL_KEY,
  mcpServerSchema,
  resolveMcpStarterServer,
  type EntryName,
  type McpServer,
  type ProfileDetail,
  type ProfileMcpServerSummary,
  type SecretKey,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { addStarter } from "../../lib/queries.ts";
import { McpAuthKindSelect } from "../auth-setup/mcp-auth-kind-select.tsx";
import {
  McpConnectForm,
  useMcpConnection,
  useMcpDisconnect,
} from "../auth-setup/mcp-connect-form.tsx";
import { McpStarterUrlField } from "../integration-setup/mcp-starter-url-field.tsx";
import {
  mcpConnectionBadge,
  McpServerIcon,
  mcpServerDetail,
  useMcpStarters,
} from "./mcp-server-info.tsx";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import { setupToastId, useSetupCompletion, WizardShell } from "./wizard-shell.tsx";
import { CenteredSpinner } from "../centered-spinner.tsx";

export function McpServerWizard({
  profile,
  name,
  onBack,
}: {
  profile: ProfileDetail;
  name: EntryName;
  onBack: () => void;
}) {
  const applyUpdate = useApplyProfileUpdate();
  const starter = useMcpStarters().find((entry) => entry.id === name);
  const entry = profile.mcpServers.find((server) => server.name === name);
  const connection = useMcpConnection(profile.id, name, entry?.server);
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | undefined>(undefined);
  const displayName = starter?.name ?? name;

  const addMutation = useMutation({
    mutationFn: (config: Record<string, string>) =>
      addStarter({ profileId: profile.id, starterId: name, config }),
    onSuccess: (data) => {
      applyUpdate(data);
      toast.add({ id: setupToastId(name), type: "success", title: `Added ${displayName}` });
    },
  });

  useSetupCompletion(connection.loaded ? connection.connected : undefined, () => {
    toast.add({ id: setupToastId(name), type: "success", title: `Connected ${displayName}` });
    onBack();
  });

  if (entry === undefined && starter === undefined) {
    return (
      <WizardShell
        icon={<McpServerIcon starter={undefined} />}
        title="MCP server not found"
        onBack={onBack}
      >
        <p className="text-sm text-muted-foreground">
          This profile has no MCP server named {name}, and no starter has that name.
        </p>
      </WizardShell>
    );
  }

  const formId = `mcp-starter-${name}`;

  const handleAdd = (event: FormEvent) => {
    event.preventDefault();

    if (starter === undefined || starter.url.kind === "fixed") {
      addMutation.mutate({});

      return;
    }

    const resolved = resolveMcpStarterServer(starter, { [MCP_STARTER_URL_KEY]: url });

    if (!resolved.ok) {
      setUrlError(resolved.errors[MCP_STARTER_URL_KEY]);

      return;
    }

    setUrlError(undefined);
    addMutation.mutate({ [MCP_STARTER_URL_KEY]: resolved.server.url });
  };

  return (
    <WizardShell
      icon={<McpServerIcon starter={starter} />}
      title={entry === undefined ? `Add ${displayName}` : displayName}
      status={
        entry === undefined ? (
          <StatusBadge status="attention">Not added</StatusBadge>
        ) : (
          mcpConnectionBadge(connection)
        )
      }
      description={entry === undefined ? undefined : mcpServerDetail(entry.server)}
      onBack={onBack}
      footer={
        entry === undefined ? (
          <Button type="submit" form={formId} size="sm" disabled={addMutation.isPending}>
            {addMutation.isPending ? "Adding…" : `Add ${displayName}`}
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={onBack}>
            Done
          </Button>
        )
      }
    >
      {entry === undefined && starter !== undefined ? (
        <form id={formId} onSubmit={handleAdd} className="space-y-3">
          {starter.url.kind === "prompt" ? (
            <McpStarterUrlField
              id={`${formId}-url`}
              url={starter.url}
              value={url}
              error={urlError}
              onChange={setUrl}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Adds {starter.name} at <code>{starter.url.url}</code> to this profile.
            </p>
          )}
          {addMutation.error !== null && <FieldError>{addMutation.error.message}</FieldError>}
        </form>
      ) : entry === undefined ? null : !connection.loaded ? (
        <CenteredSpinner />
      ) : connection.connected ? (
        <McpConnectedStep profileId={profile.id} entry={entry} secretKey={connection.secretKey} />
      ) : (
        <McpConnectForm profileId={profile.id} name={entry.name} server={entry.server} />
      )}
    </WizardShell>
  );
}

function McpConnectedStep({
  profileId,
  entry,
  secretKey,
}: {
  profileId: string;
  entry: ProfileMcpServerSummary;
  secretKey: SecretKey;
}) {
  const disconnectMutation = useMcpDisconnect(profileId, entry, secretKey);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Agent runs in this profile can use {entry.name}. Disconnect to sign in again or use a
          different key.
        </p>
        <Button
          type="button"
          variant="destructive-outline"
          size="sm"
          disabled={disconnectMutation.isPending}
          onClick={() => disconnectMutation.mutate()}
        >
          Disconnect
        </Button>
      </div>
      {disconnectMutation.error !== null && (
        <FieldError>{disconnectMutation.error.message}</FieldError>
      )}
    </div>
  );
}

export function CustomMcpWizard({
  profile,
  onBack,
  onCreated,
}: {
  profile: ProfileDetail;
  onBack: () => void;
  onCreated: (name: EntryName) => void;
}) {
  const applyUpdate = useApplyProfileUpdate();
  const starters = useMcpStarters();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [authKind, setAuthKind] = useState<"oauth" | "api-key">("oauth");
  const [validationError, setValidationError] = useState<string | null>(null);
  const takenNames = new Set<string>([
    ...profile.mcpServers.map((entry) => entry.name),
    ...starters.map((starter) => starter.id),
  ]);

  const mutation = useMutation({
    mutationFn: async (input: { name: EntryName; server: McpServer }) =>
      unwrapJson(
        await appClient.profiles[":profileId"].mcp[":name"].$put({
          param: { profileId: profile.id, name: input.name },
          json: input.server,
        }),
      ),
    onSuccess: (data, input) => {
      applyUpdate(data);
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
      icon={<McpServerIcon starter={undefined} />}
      title="Add a remote MCP server"
      description="The daemon keeps the server's token or API key. Agent runs reach the server through the secret proxy, so the credential never reaches the agent."
      onBack={onBack}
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
