import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  entryNameSchema,
  MCP_STARTER_URL_KEY,
  mcpExposureSchema,
  mcpServerSchema,
  resolveMcpStarterServer,
  type EntryName,
  type McpExposure,
  type McpServer,
  type McpStarter,
  type McpStarterUrl,
  type ProfileDetail,
  type ProfileMcpServerSummary,
} from "@tetherbox/core/app";
import { PlusIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { appClient, expectOk, unwrapJson } from "../../../lib/api.ts";
import {
  deleteSecret,
  invalidateSecretQueries,
  startersQueryOptions,
} from "../../../lib/queries.ts";
import { McpAuthKindSelect } from "../../auth-setup/mcp-auth-kind-select.tsx";
import { McpConnectForm, useMcpConnection } from "../../auth-setup/mcp-connect-form.tsx";
import { McpStarterUrlField } from "../../integration-setup/mcp-starter-url-field.tsx";
import { AddStarterDialog } from "./add-starter-dialog.tsx";
import { IntegrationIcon, McpIcon } from "../../integration-icons.tsx";
import { ExpandableRow, RemoveRowButton, SectionHeader, SettingGroup } from "../shared.tsx";

export function McpServerRow({
  profileId,
  entry,
  defaultExpanded = false,
  onRemoved,
}: {
  profileId: string;
  entry: ProfileMcpServerSummary;
  defaultExpanded?: boolean;
  onRemoved?: ((data: { profile: ProfileDetail }) => void) | undefined;
}) {
  const queryClient = useQueryClient();
  const startersQuery = useQuery(startersQueryOptions);
  const { loaded, connected, secretKey } = useMcpConnection(profileId, entry.name, entry.server);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const starter = startersQuery.data?.starters.find(
    (candidate) => candidate.kind === "mcp" && candidate.id === entry.name,
  );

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

  const removeMutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.profiles[":profileId"].mcp[":name"].$delete({
          param: { profileId, name: entry.name },
        }),
      ),
    onSuccess: (data) => {
      invalidateSecretQueries(queryClient, { kind: "profile", profileId });
      onRemoved?.(data);
    },
  });

  const error = disconnectMutation.error ?? removeMutation.error;

  return (
    <ExpandableRow
      icon={
        starter !== undefined ? (
          <IntegrationIcon integration={starter} />
        ) : (
          <McpIcon className="size-4 shrink-0 text-muted-foreground" />
        )
      }
      title={entry.name}
      detail={entry.server.description ?? new URL(entry.server.url).host}
      expanded={expanded}
      onToggle={() => setExpanded(!expanded)}
      actions={
        <>
          {connected ? (
            <StatusBadge status="success">Connected</StatusBadge>
          ) : (
            loaded && <StatusBadge status="attention">Not connected</StatusBadge>
          )}
          {onRemoved !== undefined && (
            <RemoveRowButton
              label={`Remove ${entry.name}`}
              disabled={removeMutation.isPending}
              onClick={() => removeMutation.mutate()}
            />
          )}
        </>
      }
    >
      {connected ? (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Agent runs in this profile can use {entry.name}.
          </p>
          <Button
            variant="destructive-outline"
            size="xs"
            disabled={disconnectMutation.isPending}
            onClick={() => disconnectMutation.mutate()}
          >
            Disconnect
          </Button>
        </div>
      ) : (
        loaded && <McpConnectForm profileId={profileId} name={entry.name} server={entry.server} />
      )}
      {error !== null && <FieldError>{error.message}</FieldError>}
    </ExpandableRow>
  );
}

export function McpServersGroup({
  profile,
  onAddAny,
  onUpdated,
}: {
  profile: ProfileDetail;
  onAddAny: () => void;
  onUpdated: (data: { profile: ProfileDetail }) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [urlPrompt, setUrlPrompt] = useState<PendingUrlPrompt | null>(null);
  const startersQuery = useQuery(startersQueryOptions);
  const owned = new Set(profile.mcpServers.map((entry) => entry.name));
  const mcpStarters = (startersQuery.data?.starters ?? []).flatMap((starter) =>
    starter.kind === "mcp" && !owned.has(starter.id) ? [starter] : [],
  );

  const addMutation = useMutation({
    mutationFn: async (input: { starterId: string; config: Record<string, string> }) =>
      unwrapJson(
        await appClient.profiles[":profileId"].starters[":starterId"].$post({
          param: { profileId: profile.id, starterId: input.starterId },
          json: { config: input.config },
        }),
      ),
    onSuccess: (data) => {
      setUrlPrompt(null);
      onUpdated(data);
    },
  });

  return (
    <>
      <SettingGroup
        title="MCP servers"
        action={
          <Button
            size="sm"
            variant="ghost"
            disabled={addMutation.isPending}
            onClick={() => setAdding(true)}
          >
            <PlusIcon data-icon="inline-start" />
            <span>Add</span>
          </Button>
        }
      >
        {profile.mcpServers.length === 0 ? (
          <div className="px-4 py-4 text-xs text-muted-foreground">
            No MCP servers yet. Add a starter or any remote MCP server.
          </div>
        ) : (
          profile.mcpServers.map((entry) => (
            <McpServerRow
              key={entry.name}
              profileId={profile.id}
              entry={entry}
              onRemoved={onUpdated}
            />
          ))
        )}
      </SettingGroup>
      <AddStarterDialog
        open={adding}
        onOpenChange={setAdding}
        title="Add an MCP server"
        starters={mcpStarters}
        onSelect={(starter) => {
          addMutation.reset();

          if (starter.url.kind === "prompt") {
            setUrlPrompt({ starter, url: starter.url });
          } else {
            setUrlPrompt(null);
            addMutation.mutate({ starterId: starter.id, config: {} });
          }
        }}
        other={{ label: "Any remote MCP server…", onSelect: onAddAny }}
      />
      {urlPrompt !== null && (
        <McpStarterUrlForm
          key={urlPrompt.starter.id}
          starter={urlPrompt.starter}
          url={urlPrompt.url}
          pending={addMutation.isPending}
          onCancel={() => setUrlPrompt(null)}
          onSubmit={(url) =>
            addMutation.mutate({
              starterId: urlPrompt.starter.id,
              config: { [MCP_STARTER_URL_KEY]: url },
            })
          }
        />
      )}
      {addMutation.error !== null && <FieldError>{addMutation.error.message}</FieldError>}
    </>
  );
}

interface PendingUrlPrompt {
  starter: McpStarter;
  url: Extract<McpStarterUrl, { kind: "prompt" }>;
}

function McpStarterUrlForm({
  starter,
  url,
  pending,
  onCancel,
  onSubmit,
}: PendingUrlPrompt & {
  pending: boolean;
  onCancel: () => void;
  onSubmit: (url: string) => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const resolved = resolveMcpStarterServer(starter, { [MCP_STARTER_URL_KEY]: value });

    if (!resolved.ok) {
      setError(resolved.errors[MCP_STARTER_URL_KEY]);

      return;
    }

    setError(undefined);
    onSubmit(resolved.server.url);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3"
    >
      <div className="text-sm font-semibold">Add {starter.name}</div>
      <McpStarterUrlField
        id={`mcp-starter-${starter.id}-url`}
        url={url}
        value={value}
        error={error}
        onChange={setValue}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add server"}
        </Button>
      </div>
    </form>
  );
}

export function AddMcpServerView({
  profileId,
  onClose,
  onSaved,
}: {
  profileId: string;
  onClose: () => void;
  onSaved: (data: { profile: ProfileDetail }) => void;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [exposure, setExposure] = useState<McpExposure>("codemode");
  const [authKind, setAuthKind] = useState<"oauth" | "api-key">("oauth");
  const [validationError, setValidationError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: { name: EntryName; server: McpServer }) =>
      unwrapJson(
        await appClient.profiles[":profileId"].mcp[":name"].$put({
          param: { profileId, name: input.name },
          json: input.server,
        }),
      ),
    onSuccess: (data) => {
      onSaved(data);
      onClose();
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const parsedName = entryNameSchema.safeParse(name.trim().toLowerCase());
    const parsedServer = mcpServerSchema.safeParse({
      url: url.trim(),
      auth: { kind: authKind },
      exposure,
      ...(description.trim() !== "" && { description: description.trim() }),
    });

    if (!parsedName.success) {
      setValidationError("Use lowercase letters, numbers, and hyphens for the name.");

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
    <div className="space-y-6">
      <SectionHeader
        onBack={onClose}
        title="Add remote MCP server"
        description="The daemon keeps the server's token or API key, and agent runs reach the server through the secret proxy, so the credential never reaches the agent."
      />
      <form onSubmit={handleSubmit} className="space-y-3">
        <Field>
          <FieldLabel htmlFor="mcp-name">Name</FieldLabel>
          <Input
            id="mcp-name"
            placeholder="linear"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="mcp-url">Server URL</FieldLabel>
          <Input
            id="mcp-url"
            placeholder="https://mcp.linear.app/mcp"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            required
          />
          <FieldDescription>
            A streamable HTTP endpoint. SSE-only and stdio servers are not supported.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="mcp-description">Description (optional)</FieldLabel>
          <Input
            id="mcp-description"
            placeholder="Issues and projects in Linear"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="mcp-auth">Authentication</FieldLabel>
          <McpAuthKindSelect id="mcp-auth" value={authKind} onChange={setAuthKind} />
        </Field>
        <Field>
          <FieldLabel htmlFor="mcp-exposure">Tool exposure</FieldLabel>
          <NativeSelect
            id="mcp-exposure"
            className="w-full"
            value={exposure}
            onChange={(event) => {
              const parsed = mcpExposureSchema.safeParse(event.target.value);

              if (parsed.success) {
                setExposure(parsed.data);
              }
            }}
          >
            <NativeSelectOption value="codemode">
              Codemode (tools found by search)
            </NativeSelectOption>
            <NativeSelectOption value="deferred">
              Deferred (loaded by tool search)
            </NativeSelectOption>
            <NativeSelectOption value="direct">Direct (always declared)</NativeSelectOption>
          </NativeSelect>
        </Field>
        {validationError !== null && <FieldError>{validationError}</FieldError>}
        {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Add server"}
          </Button>
        </div>
      </form>
    </div>
  );
}
