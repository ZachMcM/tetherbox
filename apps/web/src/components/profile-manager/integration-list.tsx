import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  IntegrationConfig,
  IntegrationSummary,
  ProfileDetail,
  ProfileMcpServerSummary,
} from "@tetherbox/core/app";
import { BlocksIcon, PlusIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { FieldError } from "@tetherbox/ui/components/field";
import { appClient, unwrapJson } from "../../lib/api.ts";
import {
  INTEGRATION_GROUPS,
  integrationGroup,
  integrationHasSetup,
  integrationKey,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";
import { getIntegrationSetupState } from "../../lib/integration-steps.ts";
import { invalidateProfileSecretQueries } from "../../lib/queries.ts";
import { useMcpConnection } from "../auth-setup/mcp-connect-form.tsx";
import type { CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import { IntegrationIcon } from "../integration-icons.tsx";
import { IntegrationBadges } from "../integration-setup/integration-badges.tsx";
import { useIntegrationSetupState } from "../integration-setup/use-integration-setup-state.ts";
import { RemoveRowButton, SettingGroup, SettingRow } from "../settings/shared.tsx";
import { integrationStatusBadge } from "./integration-status-badge.tsx";
import {
  mcpConnectionBadge,
  McpServerIcon,
  mcpServerDetail,
  useMcpStarters,
} from "./mcp-server-info.tsx";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import type { ManagerView } from "./views.ts";

export function hasIntegrations(profile: ProfileDetail): boolean {
  return profile.integrations.length > 0 || profile.mcpServers.length > 0;
}

export function AddIntegrationButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" size="sm" onClick={onClick}>
      <PlusIcon data-icon="inline-start" />
      <span>
        Add<span className="max-sm:hidden"> integration</span>
      </span>
    </Button>
  );
}

export function IntegrationList({
  profile,
  onOpen,
  onAdd,
}: {
  profile: ProfileDetail;
  onOpen: (view: ManagerView) => void;
  onAdd: () => void;
}) {
  const queryClient = useQueryClient();
  const profileId = profile.id;
  const applyUpdate = useApplyProfileUpdate();
  const { readinessByKey, installRunner, statusError } = useIntegrationSetupState({
    profileId,
    integrations: profile.integrations,
  });

  const removeIntegrationMutation = useMutation({
    mutationFn: async (integration: IntegrationSummary) =>
      unwrapJson(
        await appClient.profiles[":profileId"].integrations[":kind"][":name"].$delete({
          param: { profileId, kind: integration.kind, name: integration.id },
        }),
      ),
    onSuccess: applyUpdate,
  });

  const removeMcpMutation = useMutation({
    mutationFn: async (entry: ProfileMcpServerSummary) =>
      unwrapJson(
        await appClient.profiles[":profileId"].mcp[":name"].$delete({
          param: { profileId, name: entry.name },
        }),
      ),
    onSuccess: (data) => {
      invalidateProfileSecretQueries(queryClient, profileId);
      applyUpdate(data);
    },
  });

  const removing = removeIntegrationMutation.isPending || removeMcpMutation.isPending;
  const error = statusError ?? removeIntegrationMutation.error ?? removeMcpMutation.error ?? null;

  if (!hasIntegrations(profile)) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BlocksIcon />
          </EmptyMedia>
          <EmptyTitle>No integrations yet</EmptyTitle>
          <EmptyDescription>
            Add an MCP server, CLI, module, or skill, or ask the agent to write one later.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <AddIntegrationButton onClick={onAdd} />
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="space-y-4">
      {profile.mcpServers.length > 0 && (
        <SettingGroup title="MCP servers">
          {profile.mcpServers.map((entry) => (
            <McpServerListRow
              key={entry.name}
              profileId={profileId}
              entry={entry}
              removing={removing}
              onOpen={() => onOpen({ kind: "mcp", name: entry.name })}
              onRemove={() => removeMcpMutation.mutate(entry)}
            />
          ))}
        </SettingGroup>
      )}

      {INTEGRATION_GROUPS.map(({ group, label }) => {
        const rows = profile.integrations.filter(
          (integration) => integrationGroup(integration) === group,
        );

        return (
          rows.length > 0 && (
            <SettingGroup key={group} title={label}>
              {rows.map((integration) => (
                <IntegrationListRow
                  key={integrationKey(integration)}
                  integrationConfig={profile.config.integrationConfig}
                  integration={integration}
                  readiness={readinessByKey.get(integrationKey(integration))}
                  installRunner={installRunner}
                  removing={removing}
                  onOpen={() =>
                    onOpen({
                      kind: "integration",
                      integrationKind: integration.kind,
                      id: integration.id,
                    })
                  }
                  onRemove={() => removeIntegrationMutation.mutate(integration)}
                />
              ))}
            </SettingGroup>
          )
        );
      })}

      {error !== null && <FieldError>{error.message}</FieldError>}
    </div>
  );
}

function IntegrationListRow({
  integrationConfig,
  integration,
  readiness,
  installRunner,
  removing,
  onOpen,
  onRemove,
}: {
  integrationConfig: IntegrationConfig;
  integration: IntegrationSummary;
  readiness: IntegrationReadiness | undefined;
  installRunner: CliInstallRunner;
  removing: boolean;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const setupState = getIntegrationSetupState({
    integration,
    added: true,
    readiness,
    integrationConfig,
  });

  return (
    <SettingRow
      leading={<IntegrationIcon integration={integration} />}
      title={
        <span className="flex items-center gap-2">
          {integration.name}
          <IntegrationBadges integration={integration} />
        </span>
      }
      status={integrationStatusBadge(integration, readiness, integrationConfig, installRunner)}
      control={
        <div className="flex items-center gap-2">
          {integrationHasSetup(integration) && (
            <ManageButton needsSetup={setupState.kind === "in-progress"} onClick={onOpen} />
          )}
          <RemoveRowButton
            label={`Remove ${integration.name} from profile`}
            disabled={removing}
            onClick={onRemove}
          />
        </div>
      }
    />
  );
}

function McpServerListRow({
  profileId,
  entry,
  removing,
  onOpen,
  onRemove,
}: {
  profileId: string;
  entry: ProfileMcpServerSummary;
  removing: boolean;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const starter = useMcpStarters().find((candidate) => candidate.id === entry.name);
  const connection = useMcpConnection(profileId, entry.name, entry.server);

  return (
    <SettingRow
      leading={<McpServerIcon starter={starter} />}
      title={starter?.name ?? entry.name}
      description={mcpServerDetail(entry.server)}
      status={mcpConnectionBadge(connection)}
      control={
        <div className="flex items-center gap-2">
          {connection.loaded && (
            <ManageButton needsSetup={!connection.connected} onClick={onOpen} />
          )}
          <RemoveRowButton label={`Remove ${entry.name}`} disabled={removing} onClick={onRemove} />
        </div>
      }
    />
  );
}

function ManageButton({ needsSetup, onClick }: { needsSetup: boolean; onClick: () => void }) {
  return (
    <Button type="button" variant={needsSetup ? "outline" : "ghost"} size="xs" onClick={onClick}>
      {needsSetup ? "Finish setup" : "Manage"}
    </Button>
  );
}
