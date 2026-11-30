import type { ReactNode } from "react";
import {
  MCP_STARTER_URL_KEY,
  type IntegrationConfig,
  type StarterSummary,
} from "@tetherbox/core/app";
import { CheckCircle2Icon } from "lucide-react";
import { Checkbox } from "@tetherbox/ui/components/checkbox";
import { Field, FieldLabel } from "@tetherbox/ui/components/field";
import { IntegrationIcon } from "../integration-icons.tsx";
import { McpStarterUrlField } from "./mcp-starter-url-field.tsx";
import {
  INTEGRATION_GROUPS,
  integrationFieldKey,
  integrationKey,
  starterGroup,
  type IntegrationReadiness,
  type StarterGroup,
} from "../../lib/integration-readiness.ts";

const STARTER_GROUPS: readonly { group: StarterGroup; label: string }[] = [
  { group: "mcp", label: "MCP servers" },
  ...INTEGRATION_GROUPS,
];

export function StarterSelectionFields({
  idPrefix,
  starters,
  selectedStarters,
  integrationConfig,
  fieldErrors,
  readinessByKey,
  mcpExtras,
  onChange,
}: {
  idPrefix: string;
  starters: readonly StarterSummary[];
  selectedStarters: readonly string[];
  integrationConfig: IntegrationConfig;
  fieldErrors: Readonly<Record<string, string>>;
  readinessByKey: ReadonlyMap<string, IntegrationReadiness>;
  mcpExtras: ReactNode;
  onChange: (next: { starters: string[]; integrationConfig: IntegrationConfig }) => void;
}) {
  const selectedSet = new Set(selectedStarters);

  const toggleStarter = (starterId: string, checked: boolean) => {
    const nextSet = new Set(selectedStarters);

    if (checked) {
      nextSet.add(starterId);
    } else {
      nextSet.delete(starterId);
    }

    const nextStarters = starters.flatMap((starter) =>
      nextSet.has(starter.id) ? [starter.id] : [],
    );
    const nextConfig = Object.fromEntries(
      Object.entries(integrationConfig).filter(([id]) => nextSet.has(id)),
    );

    onChange({ starters: nextStarters, integrationConfig: nextConfig });
  };

  const setMcpStarterUrl = (starterId: string, url: string) => {
    onChange({
      starters: [...selectedStarters],
      integrationConfig: {
        ...integrationConfig,
        [starterId]: { ...integrationConfig[starterId], [MCP_STARTER_URL_KEY]: url },
      },
    });
  };

  return (
    <div className="space-y-3">
      {STARTER_GROUPS.map(({ group, label }) => {
        const members = starters.filter((starter) => starterGroup(starter) === group);

        if (members.length === 0 && group !== "mcp") {
          return null;
        }

        return (
          <div key={group} className="space-y-1.5">
            <div className="text-xs font-medium text-muted-foreground">{label}</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {members.map((starter) => {
                const checkboxId = `${idPrefix}-starter-${starter.id}`;
                const readiness =
                  starter.kind === "mcp" ? undefined : readinessByKey.get(integrationKey(starter));
                const vmReady =
                  readiness !== undefined && readiness.hasVmRequirements && readiness.isVmReady;

                return (
                  <FieldLabel key={starter.id} htmlFor={checkboxId} className="cursor-pointer">
                    <Field orientation="horizontal">
                      <Checkbox
                        id={checkboxId}
                        checked={selectedSet.has(starter.id)}
                        onCheckedChange={(value) => toggleStarter(starter.id, value)}
                      />
                      <IntegrationIcon integration={starter} />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {starter.name}
                      </span>
                      {vmReady && (
                        <CheckCircle2Icon
                          className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-label="Ready on this VM"
                        />
                      )}
                    </Field>
                  </FieldLabel>
                );
              })}
            </div>
            {members.map((starter) =>
              starter.kind === "mcp" &&
              starter.url.kind === "prompt" &&
              selectedSet.has(starter.id) ? (
                <McpStarterUrlField
                  key={starter.id}
                  id={`${idPrefix}-starter-${starter.id}-url`}
                  url={starter.url}
                  value={integrationConfig[starter.id]?.[MCP_STARTER_URL_KEY] ?? ""}
                  error={fieldErrors[integrationFieldKey(starter.id, MCP_STARTER_URL_KEY)]}
                  onChange={(url) => setMcpStarterUrl(starter.id, url)}
                />
              ) : null,
            )}
            {group === "mcp" && mcpExtras}
          </div>
        );
      })}
    </div>
  );
}
