import { useQuery } from "@tanstack/react-query";
import { integrationPagePath } from "@tetherbox/core/app";
import { createFileRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ChevronRightIcon } from "lucide-react";
import { Separator } from "@tetherbox/ui/components/separator";
import { SidebarInset, SidebarTrigger } from "@tetherbox/ui/components/sidebar";
import {
  IntegrationsSidebar,
  INTEGRATIONS_NAV,
} from "../components/integrations/integrations-sidebar.tsx";
import { CustomIntegrationWizard } from "../components/integrations/custom-integration-wizard.tsx";
import { installedName, installedRef } from "../components/integrations/installed-integration.tsx";
import { IntegrationDialog } from "../components/integrations/integration-dialog.tsx";
import { CustomMcpWizard } from "../components/integrations/mcp-wizard.tsx";
import { useMcpStarters } from "../components/integrations/mcp-server-info.tsx";
import { integrationsQueryOptions } from "../lib/queries.ts";
import { usePreferences } from "../lib/preferences.ts";

const ADD_INTEGRATION_DIALOGS = ["mcp", "custom"] as const;

type AddIntegrationDialog = (typeof ADD_INTEGRATION_DIALOGS)[number];

interface IntegrationsSearch {
  add?: AddIntegrationDialog;
}

function AddIntegrationDialogs() {
  const navigate = useNavigate();
  const { add } = Route.useSearch();
  const { data } = useQuery(integrationsQueryOptions);
  const close = () => void navigate({ to: ".", search: ({ add: _closed, ...rest }) => rest });

  return (
    <IntegrationDialog open={add !== undefined} onClose={close}>
      {add === "mcp" && (
        <CustomMcpWizard
          installed={data?.integrations ?? []}
          onCreated={(name) =>
            void navigate({ to: "/integrations/$kind/$id", params: { kind: "mcp", id: name } })
          }
        />
      )}
      {add === "custom" && (
        <CustomIntegrationWizard
          onSubmit={(prompt) => void navigate({ to: "/", search: { prompt } })}
        />
      )}
    </IntegrationDialog>
  );
}

function IntegrationsLayout() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { data } = useQuery(integrationsQueryOptions);
  const mcpStarters = useMcpStarters();
  const entry = data?.integrations.find(
    (integration) => pathname === integrationPagePath(installedRef(integration)),
  );
  const name =
    INTEGRATIONS_NAV.find((item) => item.to === pathname)?.label ??
    (entry === undefined ? pathname.split("/").at(-1) : installedName(entry, mcpStarters));
  const { preferences, updatePreferences } = usePreferences();

  useEffect(() => {
    if (!preferences.integrationsVisited) {
      updatePreferences({ integrationsVisited: true });
    }
  }, [preferences.integrationsVisited, updatePreferences]);

  return (
    <>
      <IntegrationsSidebar pathname={pathname} />
      <SidebarInset className="min-h-0 overflow-hidden">
        <header className="flex h-16 shrink-0 items-center gap-2 px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-2 data-vertical:h-4 data-vertical:self-center"
          />
          <span className="text-sm text-muted-foreground">Integrations</span>
          {name !== undefined && name !== "" && (
            <>
              <ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
              <span className="truncate text-sm font-medium">{name}</span>
            </>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-4xl px-4 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))] md:px-10 md:pt-4">
            <Outlet />
          </div>
        </div>
      </SidebarInset>
      <AddIntegrationDialogs />
    </>
  );
}

export const Route = createFileRoute("/integrations")({
  validateSearch: (search: Record<string, unknown>): IntegrationsSearch => {
    const add = ADD_INTEGRATION_DIALOGS.find((dialog) => dialog === search.add);

    return add === undefined ? {} : { add };
  },
  component: IntegrationsLayout,
});
