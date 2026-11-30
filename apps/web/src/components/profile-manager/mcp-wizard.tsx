import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  entryNameSchema,
  MCP_STARTER_URL_KEY,
  mcpServerSchema,
  resolveMcpStarterServer,
  type EntryName,
  type McpServer,
  type McpStarter,
  type ProfileDetail,
  type ProfileMcpServerSummary,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { appClient, expectOk, unwrapJson } from "../../lib/api.ts";
import { deleteSecret, invalidateSecretQueries, startersQueryOptions } from "../../lib/queries.ts";
import { McpAuthKindSelect } from "../auth-setup/mcp-auth-kind-select.tsx";
import { McpConnectForm, useMcpConnection } from "../auth-setup/mcp-connect-form.tsx";
import { IntegrationIcon, McpIcon } from "../integration-icons.tsx";
import { McpStarterUrlField } from "../integration-setup/mcp-starter-url-field.tsx";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import { WizardShell } from "./wizard-shell.tsx";

export function useMcpStarters(): readonly McpStarter[] {
  const startersQuery = useQuery(startersQueryOptions);

  return (startersQuery.data?.starters ?? []).flatMap((starter) =>
    starter.kind === "mcp" ? [starter] : [],
  );
}

export function McpServerIcon({ starter }: { starter: McpStarter | undefined }) {
  return starter !== undefined ? (
    <IntegrationIcon integration={starter} />
  ) : (
    <McpIcon className="size-4 shrink-0 text-muted-foreground" />
  );
}

export function mcpServerDetail(server: McpServer): string {
  return server.description ?? new URL(server.url).host;
}

export function McpServerWizard({
  profile,
  name,
  onBack,
  onAddAnother,
}: {
  profile: ProfileDetail;
  name: EntryName;
  onBack: () => void;
  onAddAnother: () => void;
}) {
  const starter = useMcpStarters().find((entry) => entry.id === name);
  const entry = profile.mcpServers.find((server) => server.name === name);
  const connection = useMcpConnection(profile.id, name, entry?.server);
  const [selectedKey, setSelectedKey] = useState<"add" | "connect" | null>(null);

  if (entry === undefined && starter === undefined) {
    return (
      <WizardShell
        icon={<McpServerIcon starter={undefined} />}
        title="MCP server not found"
        onBack={onBack}
        footer={
          <Button type="button" variant="outline" onClick={onBack}>
            Back
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">
          This profile has no MCP server named {name}, and no starter has that name.
        </p>
      </WizardShell>
    );
  }

  const hasAddStep = entry === undefined || starter?.url.kind === "prompt";
  const steps = [
    ...(hasAddStep
      ? [
          {
            key: "add" as const,
            label: starter?.url.kind === "prompt" ? "Server URL" : "Add",
            done: entry !== undefined,
          },
        ]
      : []),
    { key: "connect" as const, label: "Connect", done: connection.connected },
  ];
  const currentKey = steps.find((step) => !step.done)?.key;
  const shownKey = selectedKey ?? currentKey;

  return (
    <WizardShell
      icon={<McpServerIcon starter={starter} />}
      title={entry !== undefined ? (starter?.name ?? name) : `Add ${starter?.name ?? name}`}
      description={entry === undefined ? undefined : mcpServerDetail(entry.server)}
      onBack={onBack}
      steps={steps.map((step) => ({
        ...step,
        active: step.key === shownKey,
        onSelect: step.done || step.key === currentKey ? () => setSelectedKey(step.key) : undefined,
      }))}
      footer={
        currentKey === undefined ? (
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
      {shownKey === "add" && starter !== undefined && (
        <McpStarterAddStep
          profileId={profile.id}
          starter={starter}
          added={entry}
          onAdded={() => setSelectedKey(null)}
        />
      )}
      {shownKey === "connect" &&
        (entry === undefined ? (
          <p className="text-sm text-muted-foreground">Add the server first.</p>
        ) : !connection.loaded ? (
          <Spinner className="size-4 text-muted-foreground" />
        ) : connection.connected ? (
          <McpConnectedStep profileId={profile.id} entry={entry} secretKey={connection.secretKey} />
        ) : (
          <McpConnectForm profileId={profile.id} name={entry.name} server={entry.server} />
        ))}
      {shownKey === undefined && (
        <p className="text-sm text-muted-foreground">
          {name} is connected. Agent runs in this profile can use it.
        </p>
      )}
    </WizardShell>
  );
}

function McpStarterAddStep({
  profileId,
  starter,
  added,
  onAdded,
}: {
  profileId: string;
  starter: McpStarter;
  added: ProfileMcpServerSummary | undefined;
  onAdded: () => void;
}) {
  const applyUpdate = useApplyProfileUpdate(profileId);
  const [value, setValue] = useState(added?.server.url ?? "");
  const [error, setError] = useState<string | undefined>(undefined);

  const addMutation = useMutation({
    mutationFn: async (config: Record<string, string>) =>
      unwrapJson(
        await appClient.profiles[":profileId"].starters[":starterId"].$post({
          param: { profileId, starterId: starter.id },
          json: { config },
        }),
      ),
    onSuccess: (data) => {
      applyUpdate(data);
      onAdded();
    },
  });

  if (added !== undefined) {
    return (
      <p className="text-sm text-muted-foreground">
        {starter.name} connects to <code>{added.server.url}</code>. Remove and add it again to
        change the URL.
      </p>
    );
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (starter.url.kind === "fixed") {
      addMutation.mutate({});

      return;
    }

    const resolved = resolveMcpStarterServer(starter, { [MCP_STARTER_URL_KEY]: value });

    if (!resolved.ok) {
      setError(resolved.errors[MCP_STARTER_URL_KEY]);

      return;
    }

    setError(undefined);
    addMutation.mutate({ [MCP_STARTER_URL_KEY]: resolved.server.url });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {starter.url.kind === "prompt" ? (
        <McpStarterUrlField
          id={`mcp-starter-${starter.id}-url`}
          url={starter.url}
          value={value}
          error={error}
          onChange={setValue}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          Adds {starter.name} at <code>{starter.url.url}</code> to this profile.
        </p>
      )}
      {addMutation.error !== null && <FieldError>{addMutation.error.message}</FieldError>}
      <div className="flex justify-end">
        <Button type="submit" disabled={addMutation.isPending}>
          {addMutation.isPending ? "Adding…" : "Add server"}
        </Button>
      </div>
    </form>
  );
}

function McpConnectedStep({
  profileId,
  entry,
  secretKey,
}: {
  profileId: string;
  entry: ProfileMcpServerSummary;
  secretKey: ReturnType<typeof useMcpConnection>["secretKey"];
}) {
  const queryClient = useQueryClient();
  const disconnectMutation = useMutation({
    mutationFn: async () =>
      entry.server.auth.kind === "api-key"
        ? deleteSecret({ kind: "profile", profileId }, secretKey)
        : expectOk(
            await appClient.profiles[":profileId"].oauth[":target"].$delete({
              param: { profileId, target: secretKey },
            }),
          ),
    onSuccess: () => invalidateSecretQueries(queryClient, { kind: "profile", profileId }),
  });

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
  const applyUpdate = useApplyProfileUpdate(profile.id);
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
      steps={[
        { key: "server", label: "Server", done: false, active: true, onSelect: undefined },
        { key: "connect", label: "Connect", done: false, active: false, onSelect: undefined },
      ]}
      footer={
        <Button type="button" variant="ghost" onClick={onBack}>
          Cancel
        </Button>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3">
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
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Adding…" : "Add server"}
          </Button>
        </div>
      </form>
    </WizardShell>
  );
}
