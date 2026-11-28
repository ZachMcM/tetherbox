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

  const toggleIntegration = (catalogId: string, checked: boolean) => {
    const nextSet = new Set(selectedIntegrations);

    if (checked) {
      nextSet.add(catalogId);
    } else {
      nextSet.delete(catalogId);
    }

    const nextSelected = integrations.filter((integration) => nextSet.has(integration.catalogId));
    const nextIntegrations = nextSelected.map((integration) => integration.catalogId);
    const configKeys = new Set(nextSelected.map((integration) => integration.id));
    const nextConfig: Record<string, Record<string, string>> = {};

    for (const [id, values] of Object.entries(integrationConfig)) {
      if (configKeys.has(id)) {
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
                const checked = selectedSet.has(integration.catalogId);
                const checkboxId = `${idPrefix}-integration-${integration.catalogId}`;
                const readiness = readinessById.get(integration.catalogId);
                const vmReady =
                  readiness !== undefined && readiness.hasVmRequirements && readiness.isVmReady;

                return (
                  <FieldLabel
                    key={integration.catalogId}
                    htmlFor={checkboxId}
                    className="cursor-pointer"
                  >
                    <Field orientation="horizontal">
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        onCheckedChange={(value) => toggleIntegration(integration.catalogId, value)}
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
