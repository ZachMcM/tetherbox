import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { integrationKey } from "@tetherbox/core/app";
import { AlertCircleIcon, SearchIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import { Empty, EmptyHeader, EmptyTitle } from "@tetherbox/ui/components/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@tetherbox/ui/components/input-group";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@tetherbox/ui/components/item";
import { CenteredSpinner } from "../../components/centered-spinner.tsx";
import { IntegrationIcon, McpIcon } from "../../components/integration-icons.tsx";
import { IntegrationBadges } from "../../components/integration-setup/integration-badges.tsx";
import { InstallStarter } from "../../components/integrations/install-starter.tsx";
import {
  findInstalled,
  integrationParams,
  starterRef,
} from "../../components/integrations/installed-integration.tsx";
import { IntegrationDialog } from "../../components/integrations/integration-dialog.tsx";
import { CustomMcpWizard } from "../../components/integrations/mcp-wizard.tsx";
import { SectionHeader } from "../../components/settings/shared.tsx";
import {
  INTEGRATION_GROUPS,
  integrationKindLabel,
  starterGroup,
} from "../../lib/integration-readiness.ts";
import { integrationsQueryOptions, startersQueryOptions } from "../../lib/queries.ts";

const STARTER_GROUPS = [{ group: "mcp", label: "MCP servers" }, ...INTEGRATION_GROUPS] as const;
const groupHeading = "font-heading text-sm font-semibold text-muted-foreground mb-2";

function StartersPage() {
  const navigate = useNavigate();
  const installed = useQuery(integrationsQueryOptions);
  const catalog = useQuery(startersQueryOptions);
  const [search, setSearch] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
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
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {members.map((starter) => {
                      const ref = starterRef(starter);
                      const exists =
                        findInstalled(installed.data?.integrations ?? [], ref) !== undefined;

                      return (
                        <Item variant="outline" key={integrationKey(ref)}>
                          <ItemMedia variant="icon">
                            <IntegrationIcon integration={starter} />
                          </ItemMedia>
                          <ItemContent className="min-w-0">
                            <ItemTitle className="flex-wrap">
                              {exists && <Badge variant="secondary">Installed</Badge>}
                              <span className="break-all">{starter.name}</span>
                              {starter.kind !== "mcp" && (
                                <IntegrationBadges integration={starter} />
                              )}
                            </ItemTitle>
                            <ItemDescription className="line-clamp-2">
                              {starter.setupNote ??
                                (starter.kind === "mcp"
                                  ? "MCP server"
                                  : integrationKindLabel(starter))}
                            </ItemDescription>
                          </ItemContent>
                          <ItemActions>
                            {exists ? (
                              <Button
                                size="sm"
                                variant="ghost"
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
                            )}
                          </ItemActions>
                        </Item>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {(filter === "" || matches.length > 0) && (
              <section>
                <h3 className={groupHeading}>Other</h3>
                <Item variant="outline">
                  <ItemMedia variant="icon">
                    <McpIcon className="size-4" />
                  </ItemMedia>
                  <ItemContent className="min-w-0">
                    <ItemTitle>Any remote MCP server</ItemTitle>
                    <ItemDescription>Connect an MCP server by URL.</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button size="sm" variant="outline" onClick={() => setCustomOpen(true)}>
                      Add
                    </Button>
                  </ItemActions>
                </Item>
              </section>
            )}
          </div>
        )}
      </div>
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

export const Route = createFileRoute("/integrations/starters")({ component: StartersPage });
