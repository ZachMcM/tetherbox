import { type IntegrationSummary } from "@tetherbox/core/app";
import { Badge } from "@tetherbox/ui/components/badge";
import { integrationKindLabel } from "../../lib/integration-readiness.ts";

export function IntegrationBadges({ integration }: { integration: IntegrationSummary }) {
  return (
    <>
      <Badge variant="attribute">{integrationKindLabel(integration)}</Badge>
      <Badge variant="attribute">
        {integration.source === "builtin" ? "Built-in" : "Made by agent"}
      </Badge>
    </>
  );
}
