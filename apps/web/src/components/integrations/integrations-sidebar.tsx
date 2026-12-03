import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  integrationKey,
  integrationPagePath,
  type IntegrationConfig,
  type InstalledIntegration,
} from "@tetherbox/core/app";
import { ArrowLeftIcon, LayoutGridIcon, SparklesIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@tetherbox/ui/components/sidebar";
import { lastAppLocation } from "../../lib/last-app-location.ts";
import { integrationsQueryOptions } from "../../lib/queries.ts";
import { CenteredSpinner } from "../centered-spinner.tsx";
import {
  InstalledIcon,
  installedByName,
  installedRef,
  integrationParams,
  useIntegrationSetupState,
} from "./installed-integration.tsx";
import { McpIcon } from "../integration-icons.tsx";
import { useMcpStarters } from "./mcp-server-info.tsx";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

export const INTEGRATIONS_NAV = [
  { to: "/integrations/starters", label: "Starters", Icon: LayoutGridIcon },
] as const;

function InstalledMenuItem({
  entry,
  config,
  name,
  pathname,
}: {
  entry: InstalledIntegration;
  config: IntegrationConfig;
  name: string;
  pathname: string;
}) {
  const { needsSetup } = useIntegrationSetupState(entry, config);
  const ref = installedRef(entry);

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={pathname === integrationPagePath(ref)}
        render={<Link to="/integrations/$kind/$id" params={integrationParams(ref)} />}
      >
        <LogoTile size="sm">
          <InstalledIcon entry={entry} />
        </LogoTile>
        <span className="truncate">{name}</span>
      </SidebarMenuButton>
      {needsSetup && (
        <SidebarMenuBadge aria-label="Needs setup">
          <span className="size-1.5 rounded-full bg-amber-500" />
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}

export function IntegrationsSidebar({ pathname }: { pathname: string }) {
  const navigate = useNavigate();
  const query = useQuery(integrationsQueryOptions);
  const starters = useMcpStarters();
  const installed = installedByName(query.data?.integrations ?? [], starters);

  return (
    <Sidebar>
      <SidebarHeader className="px-3 pt-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              className="text-sidebar-foreground/75"
              onClick={() => void navigate({ href: lastAppLocation() })}
            >
              <ArrowLeftIcon className="size-4" />
              <span>Back</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="pt-0">
          <SidebarGroupContent>
            <SidebarMenu>
              {INTEGRATIONS_NAV.map(({ to, label, Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton isActive={pathname === to} render={<Link to={to} />}>
                    <Icon className="size-4" />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Installed</SidebarGroupLabel>
          <SidebarGroupContent>
            {query.isPending ? (
              <CenteredSpinner />
            ) : query.error ? (
              <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>
            ) : installed.length === 0 ? (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">Nothing installed yet</div>
            ) : (
              <SidebarMenu>
                {installed.map(({ entry, name }) => (
                  <InstalledMenuItem
                    key={integrationKey(installedRef(entry))}
                    entry={entry}
                    config={query.data.config}
                    name={name}
                    pathname={pathname}
                  />
                ))}
              </SidebarMenu>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="." search={(previous) => ({ ...previous, add: "mcp" })} />}
            >
              <McpIcon className="size-4" />
              <span>Add MCP server</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              render={<Link to="." search={(previous) => ({ ...previous, add: "custom" })} />}
            >
              <SparklesIcon className="size-4" />
              <span>Add custom integration</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
