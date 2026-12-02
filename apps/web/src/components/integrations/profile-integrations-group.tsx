import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  integrationKey,
  type IntegrationConfig,
  type InstalledIntegration,
  type ProfileId,
} from "@tetherbox/core/app";
import { BlocksIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { integrationKindLabel } from "../../lib/integration-readiness.ts";
import { integrationsQueryOptions } from "../../lib/queries.ts";
import { CenteredSpinner } from "../centered-spinner.tsx";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";
import {
  InstalledIcon,
  installedByName,
  installedRef,
  useIntegrationSetupState,
} from "./installed-integration.tsx";
import { IntegrationSwitch } from "./integration-switch.tsx";
import { useMcpStarters } from "./mcp-server-info.tsx";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

function ProfileIntegrationRow({
  entry,
  name,
  config,
  profileId,
}: {
  entry: InstalledIntegration;
  name: string;
  config: IntegrationConfig;
  profileId: ProfileId;
}) {
  const { needsSetup } = useIntegrationSetupState(entry, config);

  return (
    <SettingRow
      leading={
        <LogoTile>
          <InstalledIcon entry={entry} />
        </LogoTile>
      }
      title={<span className="break-all">{name}</span>}
      description={entry.kind === "mcp" ? "MCP server" : integrationKindLabel(entry.integration)}
      status={needsSetup ? <StatusBadge status="attention">Needs setup</StatusBadge> : undefined}
      control={<IntegrationSwitch entry={entry} profileId={profileId} label={`Enable ${name}`} />}
    />
  );
}

export function ProfileIntegrationsGroup({ profileId }: { profileId: ProfileId }) {
  const query = useQuery(integrationsQueryOptions);
  const starters = useMcpStarters();

  const empty =
    query.isSuccess && query.data.integrations.length === 0 ? (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BlocksIcon />
          </EmptyMedia>
          <EmptyTitle>No integrations installed</EmptyTitle>
          <EmptyDescription>Install a starter, or ask an agent to build one.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link to="/integrations/starters" />}
          >
            Browse starters
          </Button>
        </EmptyContent>
      </Empty>
    ) : undefined;

  return (
    <SettingGroup
      title="Integrations"
      description="Choose what this profile loads. Manage installs and sign-ins in Integrations."
      action={
        <Button size="sm" nativeButton={false} render={<Link to="/integrations" />}>
          Manage
        </Button>
      }
      empty={empty}
    >
      {query.isPending ? (
        <CenteredSpinner />
      ) : query.error !== null ? (
        <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>
      ) : (
        installedByName(query.data.integrations, starters).map(({ entry, name }) => (
          <ProfileIntegrationRow
            key={integrationKey(installedRef(entry))}
            entry={entry}
            name={name}
            config={query.data.config}
            profileId={profileId}
          />
        ))
      )}
    </SettingGroup>
  );
}
