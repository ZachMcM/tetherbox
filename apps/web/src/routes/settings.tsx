import { createFileRoute, Outlet, useParams } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { Separator } from "@tetherbox/ui/components/separator";
import { SidebarInset, SidebarTrigger } from "@tetherbox/ui/components/sidebar";
import { SettingsSidebar } from "../components/settings/settings-sidebar.tsx";
import { parseSettingsTab, settingsTabLabel } from "../components/settings/types.ts";

function SettingsLayout() {
  const activeTab = useParams({ strict: false, select: (params) => parseSettingsTab(params.tab) });

  return (
    <>
      <SettingsSidebar activeTab={activeTab} />
      <SidebarInset className="min-h-0 overflow-hidden">
        <header className="flex h-16 shrink-0 items-center gap-2 px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-2 data-vertical:h-4 data-vertical:self-center"
          />
          <span className="text-sm text-muted-foreground">Settings</span>
          {activeTab !== undefined && (
            <>
              <ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
              <span className="truncate text-sm font-medium">{settingsTabLabel(activeTab)}</span>
            </>
          )}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-4xl px-4 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))] md:px-10 md:pt-4">
            <Outlet />
          </div>
        </div>
      </SidebarInset>
    </>
  );
}

export const Route = createFileRoute("/settings")({
  component: SettingsLayout,
});
