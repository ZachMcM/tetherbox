import { useEffect } from "react";
import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { SidebarInset } from "@tetherbox/ui/components/sidebar";
import { AppSidebar } from "../components/app-sidebar.tsx";
import { ChannelsIntroDialog } from "../components/channels-intro-dialog.tsx";
import { IntegrationsIntroDialog } from "../components/integrations-intro-dialog.tsx";
import { rememberAppHref } from "../lib/last-app-location.ts";

function AppLayout() {
  const href = useRouterState({ select: (state) => state.location.href });

  useEffect(() => {
    rememberAppHref(href);
  }, [href]);

  return (
    <>
      <AppSidebar />
      <SidebarInset className="min-h-0 overflow-hidden">
        <Outlet />
      </SidebarInset>
      <IntegrationsIntroDialog />
      <ChannelsIntroDialog />
    </>
  );
}

export const Route = createFileRoute("/_app")({
  component: AppLayout,
});
