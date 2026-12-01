import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  integrationKey,
  type IntegrationConfig,
  type InstalledIntegration,
  type ProfileId,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@tetherbox/ui/components/empty";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { integrationKindLabel } from "../../lib/integration-readiness.ts";
import { integrationsQueryOptions } from "../../lib/queries.ts";
import { CenteredSpinner } from "../centered-spinner.tsx";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";
import {
  InstalledIcon,
  installedName,
  installedRef,
  useIntegrationNeedsSetup,
} from "./installed-integration.tsx";
import { IntegrationSwitch } from "./integration-switch.tsx";
import { useMcpStarters } from "./mcp-server-info.tsx";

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
  const { needsSetup } = useIntegrationNeedsSetup(entry, config);

  return (
    <SettingRow
      leading={<InstalledIcon entry={entry} />}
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

  return (
    <SettingGroup
      title="Integrations"
      description="Choose what this profile loads. Manage installs and sign-ins in Integrations."
      action={
        <Button
          size="sm"
          variant="outline"
          nativeButton={false}
          render={<Link to="/integrations" />}
        >
          Manage
        </Button>
      }
    >
      {query.isPending ? (
        <CenteredSpinner />
      ) : query.error !== null ? (
        <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>
      ) : query.data.integrations.length > 0 ? (
        query.data.integrations
          .map((entry) => ({ entry, name: installedName(entry, starters) }))
          .toSorted((a, b) => a.name.localeCompare(b.name))
          .map(({ entry, name }) => (
            <ProfileIntegrationRow
              key={integrationKey(installedRef(entry))}
              entry={entry}
              name={name}
              config={query.data.config}
              profileId={profileId}
            />
          ))
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No integrations installed</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" nativeButton={false} render={<Link to="/integrations/starters" />}>
              Browse starters
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </SettingGroup>
  );
}
