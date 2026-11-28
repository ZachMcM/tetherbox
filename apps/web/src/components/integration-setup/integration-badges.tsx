import { useQuery } from "@tanstack/react-query";
import { type IntegrationSummary } from "@tetherbox/core/app";
import { Badge } from "@tetherbox/ui/components/badge";
import { integrationKindLabel } from "../../lib/integration-readiness.ts";
import { profilesQueryOptions } from "../../lib/queries.ts";

function SourceBadge({ source }: { source: IntegrationSummary["source"] }) {
  const profilesQuery = useQuery(profilesQueryOptions);

  if (source.kind === "builtin") {
    return <Badge variant="attribute">Built-in</Badge>;
  }

  const profile = profilesQuery.data?.profiles.find((entry) => entry.id === source.profileId);

  return <Badge variant="attribute">Made by {profile?.name ?? source.profileId}</Badge>;
}

export function IntegrationBadges({ integration }: { integration: IntegrationSummary }) {
  return (
    <>
      <Badge variant="attribute">{integrationKindLabel(integration)}</Badge>
      <SourceBadge source={integration.source} />
    </>
  );
}
