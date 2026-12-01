import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";
import { useIsMobile } from "@tetherbox/ui/hooks/use-mobile";
import { cn } from "@tetherbox/ui/lib/utils";
import { logout, queryKeys } from "../../lib/api.ts";
import { withoutProfileSearch } from "../profile-manager/views.ts";
import { ArchivedSection } from "./archived-section.tsx";
import { AppearanceSection } from "./appearance-section.tsx";
import { CliToolsSection } from "./cli-tools-section.tsx";
import { GeneralSection } from "./general-section.tsx";
import { ProfilesSection } from "./profiles-section.tsx";
import { ProvidersSection } from "./providers-section.tsx";
import { SETTINGS_NAV, type SettingsTab } from "./types.ts";

export function SettingsDialog({ activeTab }: { activeTab: SettingsTab | undefined }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();

  const setTab = (next: SettingsTab | undefined) => {
    void navigate({
      to: ".",
      search: (prev) => {
        const { settings: _removed, ...rest } = withoutProfileSearch(prev);

        return next !== undefined ? { ...rest, settings: next } : rest;
      },
      replace: next !== undefined,
    });
  };

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      setTab(undefined);
      queryClient.clear();
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth });
    },
  });

  const section = (
    <>
      {activeTab === "general" && (
        <GeneralSection
          onLogout={() => logoutMutation.mutate()}
          loggingOut={logoutMutation.isPending}
        />
      )}
      {activeTab === "appearance" && <AppearanceSection />}
      {activeTab === "providers" && <ProvidersSection />}
      {activeTab === "tools" && <CliToolsSection />}
      {activeTab === "profiles" && <ProfilesSection />}
      {activeTab === "archived" && <ArchivedSection />}
    </>
  );

  return (
    <ResponsiveDialog
      open={activeTab !== undefined}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setTab(undefined);
        }
      }}
    >
      <ResponsiveDialogContent
        className="gap-0 overflow-hidden bg-background p-0 text-foreground"
        dialogClassName="flex h-[min(90vh,920px)] w-full max-w-[calc(100%-2rem)] sm:max-w-6xl"
        drawerClassName="h-[calc(100dvh-2rem)] max-h-none"
      >
        {isMobile ? (
          <>
            <div className="flex items-center justify-between px-4 pb-2">
              <ResponsiveDialogTitle className="font-heading text-lg font-semibold">
                Settings
              </ResponsiveDialogTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Close settings"
                onClick={() => setTab(undefined)}
              >
                <XIcon />
              </Button>
            </div>
            <nav className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-border px-4 pb-3">
              {SETTINGS_NAV.map((item) => (
                <button
                  key={item.tab}
                  ref={
                    activeTab === item.tab
                      ? (element) => element?.scrollIntoView({ block: "nearest", inline: "center" })
                      : undefined
                  }
                  type="button"
                  onClick={() => setTab(item.tab)}
                  aria-current={activeTab === item.tab ? "page" : undefined}
                  className={cn(
                    "shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-sm whitespace-nowrap transition-colors",
                    activeTab === item.tab
                      ? "bg-secondary font-medium text-secondary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </nav>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              {section}
            </div>
          </>
        ) : (
          <>
            <ResponsiveDialogTitle className="sr-only">Settings</ResponsiveDialogTitle>
            <aside className="w-56 shrink-0 space-y-0.5 overflow-y-auto border-r border-border bg-sidebar p-3 text-sidebar-foreground">
              <div className="px-2.5 pb-1.5 text-xs font-medium text-muted-foreground">
                Settings
              </div>
              {SETTINGS_NAV.map((item) => (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => setTab(item.tab)}
                  aria-current={activeTab === item.tab ? "page" : undefined}
                  className={cn(
                    "flex w-full cursor-pointer items-center rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors",
                    activeTab === item.tab
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </aside>
            <div className="min-w-0 flex-1 overflow-y-auto bg-background px-10 py-8">
              <div className="mx-auto max-w-4xl">{section}</div>
            </div>
          </>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
