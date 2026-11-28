import { type IntegrationConfig, type IntegrationSummary } from "@tetherbox/core/app";
import { CheckCircle2Icon } from "lucide-react";
import { Checkbox } from "@tetherbox/ui/components/checkbox";
import { Field, FieldLabel } from "@tetherbox/ui/components/field";
import { IntegrationIcon } from "../integration-icons.tsx";
import {
  INTEGRATION_CATEGORY_ORDER,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";
import { IntegrationBadges } from "./integration-badges.tsx";

export function IntegrationSelectionFields({
  idPrefix,
  integrations,
  selectedIntegrations,
  integrationConfig,
  readinessById,
  onChange,
}: {
  idPrefix: string;
  integrations: readonly IntegrationSummary[];
  selectedIntegrations: readonly string[];
  integrationConfig: IntegrationConfig;
  readinessById: ReadonlyMap<string, IntegrationReadiness>;
  onChange: (next: { integrations: string[]; integrationConfig: IntegrationConfig }) => void;
}) {
  const selectedSet = new Set(selectedIntegrations);

  const toggleIntegration = (integrationId: string, checked: boolean) => {
    const nextSet = new Set(selectedIntegrations);

    if (checked) {
      nextSet.add(integrationId);
    } else {
      nextSet.delete(integrationId);
    }

    const nextIntegrations = integrations
      .filter((integration) => nextSet.has(integration.id))
      .map((integration) => integration.id);
    const nextConfig: Record<string, Record<string, string>> = {};

    for (const [id, values] of Object.entries(integrationConfig)) {
      if (nextSet.has(id)) {
        nextConfig[id] = values;
      }
    }

    onChange({ integrations: nextIntegrations, integrationConfig: nextConfig });
  };

  return (
    <div className="space-y-3">
      {INTEGRATION_CATEGORY_ORDER.map(({ category, label }) => {
        const group = integrations.filter((integration) => integration.category === category);

        if (group.length === 0) {
          return null;
        }

        return (
          <div key={category} className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">{label}</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {group.map((integration) => {
                const checked = selectedSet.has(integration.id);
                const checkboxId = `${idPrefix}-integration-${integration.id}`;
                const readiness = readinessById.get(integration.id);
                const vmReady =
                  readiness !== undefined && readiness.hasVmRequirements && readiness.isVmReady;

                return (
                  <FieldLabel key={integration.id} htmlFor={checkboxId} className="cursor-pointer">
                    <Field orientation="horizontal">
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        onCheckedChange={(value) => toggleIntegration(integration.id, value)}
                      />
                      <IntegrationIcon integration={integration} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {integration.name}
                      </span>
                      {vmReady && (
                        <CheckCircle2Icon
                          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-label="Ready on this VM"
                        />
                      )}
                      <IntegrationBadges integration={integration} />
                    </Field>
                  </FieldLabel>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
