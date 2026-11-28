import { type IntegrationSummary, type ProfileId } from "@tetherbox/core/app";
import { Badge } from "@tetherbox/ui/components/badge";
import { integrationKindLabel } from "../../lib/integration-readiness.ts";
import { useProfileSummary } from "../../lib/queries.ts";

function AgentSourceBadge({ profileId }: { profileId: ProfileId }) {
  const profile = useProfileSummary(profileId);

  return <Badge variant="attribute">Made by {profile?.name ?? profileId}</Badge>;
}

export function IntegrationBadges({ integration }: { integration: IntegrationSummary }) {
  return (
    <>
      <Badge variant="attribute">{integrationKindLabel(integration)}</Badge>
      {integration.source.kind === "builtin" ? (
        <Badge variant="attribute">Built-in</Badge>
      ) : (
        <AgentSourceBadge profileId={integration.source.profileId} />
      )}
    </>
  );
}
