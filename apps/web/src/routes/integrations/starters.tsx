import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { integrationKey, starterRef } from "@tetherbox/core/app";
import { AlertCircleIcon, SearchIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Button } from "@tetherbox/ui/components/button";
import { Card } from "@tetherbox/ui/components/card";
import { Empty, EmptyHeader, EmptyTitle } from "@tetherbox/ui/components/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@tetherbox/ui/components/input-group";
import { CenteredSpinner } from "../../components/centered-spinner.tsx";
import { IntegrationIcon, McpIcon } from "../../components/integration-icons.tsx";
import { InstallStarter } from "../../components/integrations/install-starter.tsx";
import {
  findInstalled,
  integrationParams,
} from "../../components/integrations/installed-integration.tsx";
import { IntegrationDialog } from "../../components/integrations/integration-dialog.tsx";
import { CustomMcpWizard } from "../../components/integrations/mcp-wizard.tsx";
import { UnusedSecretsGroup } from "../../components/integrations/unused-secrets-group.tsx";
import { SectionHeader } from "../../components/settings/shared.tsx";
import { INTEGRATION_GROUPS, starterGroup } from "../../lib/integration-readiness.ts";
import { integrationsQueryOptions, startersQueryOptions } from "../../lib/queries.ts";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

const STARTER_GROUPS = [{ group: "mcp", label: "MCP servers" }, ...INTEGRATION_GROUPS] as const;
const groupHeading = "font-heading text-sm font-semibold text-muted-foreground mb-2";
const cardGrid = "grid grid-cols-1 gap-3 sm:grid-cols-2";

function StarterCard({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string | undefined;
  action: ReactNode;
}) {
  return (
    <Card className="h-full flex-row items-center gap-3 px-3 py-2.5">
      <LogoTile>{icon}</LogoTile>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{title}</div>
        <p className="line-clamp-2 min-h-[2lh] text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">{action}</div>
    </Card>
  );
}

function StartersPage() {
  const navigate = useNavigate();
  const installed = useQuery(integrationsQueryOptions);
  const catalog = useQuery(startersQueryOptions);
  const [search, setSearch] = useState("");
  const { add } = Route.useSearch();
  const customOpen = add === "mcp";
  const setCustomOpen = (open: boolean) =>
    void navigate({ to: "/integrations/starters", search: open ? { add: "mcp" } : {} });
  const filter = search.trim().toLowerCase();
  const matches = (catalog.data?.starters ?? []).filter(
    (starter) =>
      starter.name.toLowerCase().includes(filter) || starter.id.toLowerCase().includes(filter),
  );
  const error = installed.error ?? catalog.error;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Starters"
        description="Integrations Tetherbox ships. Install one to make it available to your profiles."
      />
      {(installed.data?.issues.length ?? 0) > 0 && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Integration validation issues</AlertTitle>
          <AlertDescription>
            <ul className="list-disc break-all pl-4">
              {installed.data?.issues.map((issue) => (
                <li key={`${issue.file}:${issue.message}`}>
                  <code>{issue.file}</code>: {issue.message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <div>
        <InputGroup className="mb-4">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search starters"
            placeholder="Search starters"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        {error !== null ? (
          <div className="px-4 py-4 text-xs text-destructive">{error.message}</div>
        ) : installed.isPending || catalog.isPending ? (
          <CenteredSpinner />
        ) : (
          <div className="space-y-6">
            {matches.length === 0 && (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>No starters match</EmptyTitle>
                </EmptyHeader>
              </Empty>
            )}
            {STARTER_GROUPS.map(({ group, label }) => {
              const members = matches.filter((starter) => starterGroup(starter) === group);

              if (members.length === 0) {
                return null;
              }

              return (
                <section key={group}>
                  <h3 className={groupHeading}>{label}</h3>
                  <div className={cardGrid}>
                    {members.map((starter) => {
                      const ref = starterRef(starter);
                      const exists =
                        findInstalled(installed.data?.integrations ?? [], ref) !== undefined;

                      return (
                        <StarterCard
                          key={integrationKey(ref)}
                          icon={<IntegrationIcon integration={starter} />}
                          title={starter.name}
                          description={
                            starter.kind === "mcp"
                              ? starter.server.description
                              : starter.description
                          }
                          action={
                            exists ? (
                              <Button
                                size="sm"
                                variant="outline"
                                nativeButton={false}
                                render={
                                  <Link
                                    to="/integrations/$kind/$id"
                                    params={integrationParams(ref)}
                                  />
                                }
                              >
                                Open
                              </Button>
                            ) : (
                              <InstallStarter starter={starter} />
                            )
                          }
                        />
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {(filter === "" || matches.length > 0) && (
              <section>
                <h3 className={groupHeading}>Other</h3>
                <div className={cardGrid}>
                  <StarterCard
                    icon={<McpIcon />}
                    title="Any remote MCP server"
                    description="Connect an MCP server by URL."
                    action={
                      <Button size="sm" variant="outline" onClick={() => setCustomOpen(true)}>
                        Add
                      </Button>
                    }
                  />
                </div>
              </section>
            )}
          </div>
        )}
      </div>
      <UnusedSecretsGroup />
      <IntegrationDialog open={customOpen} onClose={() => setCustomOpen(false)}>
        {customOpen && (
          <CustomMcpWizard
            installed={installed.data?.integrations ?? []}
            onCreated={(name) => {
              setCustomOpen(false);
              void navigate({ to: "/integrations/$kind/$id", params: { kind: "mcp", id: name } });
            }}
          />
        )}
      </IntegrationDialog>
    </div>
  );
}

interface StartersSearch {
  add?: "mcp";
}

export const Route = createFileRoute("/integrations/starters")({
  validateSearch: (search: Record<string, unknown>): StartersSearch =>
    search.add === "mcp" ? { add: "mcp" } : {},
  component: StartersPage,
});
