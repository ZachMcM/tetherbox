import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  MCP_STARTER_URL_KEY,
  resolveMcpStarterServer,
  type IntegrationConfig,
  type IntegrationSummary,
  type McpStarter,
  type McpStarterUrl,
  type ProfileDetail,
  type StarterSummary,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { integrationKey } from "../../lib/integration-readiness.ts";
import { IntegrationIcon } from "../integration-icons.tsx";
import { IntegrationRow } from "../settings/profile/integration-row.tsx";
import { McpServerRow } from "../settings/profile/mcp-servers-group.tsx";
import { ExpandableRow, SettingGroup } from "../settings/shared.tsx";
import { McpStarterUrlField } from "./mcp-starter-url-field.tsx";
import { useIntegrationSetupState } from "./use-integration-setup-state.ts";

export function ProfileSetupList({
  profile,
  starters,
  onUpdated,
}: {
  profile: ProfileDetail;
  starters: readonly StarterSummary[];
  onUpdated: (data: { profile: ProfileDetail }) => void;
}) {
  const profileId = profile.id;
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set());

  const pickedMcp = starters.flatMap((starter) => (starter.kind === "mcp" ? [starter] : []));
  const pickedIntegrations = starters.flatMap((starter) =>
    starter.kind === "mcp" ? [] : [starter],
  );
  const pickedMcpIds = new Set(pickedMcp.map((starter) => starter.id));
  const mcpServerByName = new Map(profile.mcpServers.map((entry) => [entry.name, entry]));
  const customServers = profile.mcpServers.filter((entry) => !pickedMcpIds.has(entry.name));
  const integrationByKey = new Map(
    profile.integrations.map((integration) => [integrationKey(integration), integration]),
  );
  const addedOrPicked = (starter: IntegrationSummary) =>
    integrationByKey.get(integrationKey(starter)) ?? starter;

  const { readinessByKey, installRunner, oauthPresets, oauthLogins, statusError } =
    useIntegrationSetupState({
      profileId,
      integrations: pickedIntegrations.map(addedOrPicked),
    });

  const toggleCollapsed = (id: string) =>
    setCollapsedIds((prev) => {
      const next = new Set(prev);

      if (!next.delete(id)) {
        next.add(id);
      }

      return next;
    });

  const addMutation = useMutation({
    mutationFn: async (input: { starterId: string; config: Record<string, string> }) =>
      unwrapJson(
        await appClient.profiles[":profileId"].starters[":starterId"].$post({
          param: { profileId, starterId: input.starterId },
          json: { config: input.config },
        }),
      ),
    onSuccess: onUpdated,
  });

  const configureMutation = useMutation({
    mutationFn: async (integrationConfig: IntegrationConfig) =>
      unwrapJson(
        await appClient.profiles[":profileId"].$patch({
          param: { profileId },
          json: { integrationConfig },
        }),
      ),
    onSuccess: onUpdated,
  });

  const saveConfig = async (
    integration: IntegrationSummary,
    pendingAdd: boolean,
    values: Record<string, string>,
  ) => {
    if (pendingAdd) {
      await addMutation.mutateAsync({ starterId: integration.id, config: values });
      toast.add({ type: "success", title: `Added ${integration.name}` });
    } else {
      await configureMutation.mutateAsync({ [integration.id]: values });
      toast.add({ type: "success", title: `Updated ${integration.name} settings` });
    }
  };

  const busy = addMutation.isPending || configureMutation.isPending;
  const error = statusError ?? addMutation.error ?? configureMutation.error ?? null;

  return (
    <div className="space-y-4">
      {(pickedMcp.length > 0 || customServers.length > 0) && (
        <SettingGroup title="MCP servers">
          {pickedMcp.map((starter) => {
            const entry = mcpServerByName.get(starter.id);

            if (entry !== undefined) {
              return (
                <McpServerRow
                  key={starter.id}
                  profileId={profileId}
                  entry={entry}
                  defaultExpanded
                />
              );
            }

            return starter.url.kind === "prompt" ? (
              <McpStarterUrlRow
                key={starter.id}
                starter={starter}
                url={starter.url}
                expanded={!collapsedIds.has(starter.id)}
                adding={addMutation.isPending && addMutation.variables.starterId === starter.id}
                disabled={busy}
                onToggle={() => toggleCollapsed(starter.id)}
                onAdd={(url) =>
                  addMutation.mutate({
                    starterId: starter.id,
                    config: { [MCP_STARTER_URL_KEY]: url },
                  })
                }
              />
            ) : null;
          })}
          {customServers.map((entry) => (
            <McpServerRow key={entry.name} profileId={profileId} entry={entry} defaultExpanded />
          ))}
        </SettingGroup>
      )}

      {pickedIntegrations.length > 0 && (
        <SettingGroup title="Integrations">
          {pickedIntegrations.map((starter) => {
            const integration = addedOrPicked(starter);
            const pendingAdd = !integrationByKey.has(integrationKey(starter));
            const key = integrationKey(integration);

            return (
              <IntegrationRow
                key={key}
                profile={profile}
                integration={integration}
                readiness={readinessByKey.get(key)}
                oauthPresets={oauthPresets}
                oauthLogins={oauthLogins}
                installRunner={installRunner}
                expanded={!collapsedIds.has(starter.id)}
                pendingAdd={pendingAdd}
                busy={busy}
                onToggleExpand={() => toggleCollapsed(starter.id)}
                onSaveConfig={(values) => saveConfig(integration, pendingAdd, values)}
              />
            );
          })}
        </SettingGroup>
      )}

      {error !== null && <FieldError>{error.message}</FieldError>}
    </div>
  );
}

function McpStarterUrlRow({
  starter,
  url,
  expanded,
  adding,
  disabled,
  onToggle,
  onAdd,
}: {
  starter: McpStarter;
  url: Extract<McpStarterUrl, { kind: "prompt" }>;
  expanded: boolean;
  adding: boolean;
  disabled: boolean;
  onToggle: () => void;
  onAdd: (url: string) => void;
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
    onAdd(resolved.server.url);
  };

  return (
    <ExpandableRow
      icon={<IntegrationIcon integration={starter} />}
      title={starter.name}
      detail={starter.server.description}
      expanded={expanded}
      onToggle={onToggle}
      actions={<StatusBadge status="attention">Needs URL</StatusBadge>}
    >
      <form onSubmit={handleSubmit} className="space-y-2.5">
        <McpStarterUrlField
          id={`setup-mcp-starter-${starter.id}-url`}
          url={url}
          value={value}
          error={error}
          onChange={setValue}
        />
        <div className="flex justify-end">
          <Button type="submit" size="xs" disabled={disabled}>
            {adding ? "Adding…" : "Add server"}
          </Button>
        </div>
      </form>
    </ExpandableRow>
  );
}
