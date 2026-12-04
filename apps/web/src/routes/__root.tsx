import { useEffect } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Outlet,
  redirect,
  useRouter,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Button } from "@tetherbox/ui/components/button";
import { SidebarProvider, useSidebar } from "@tetherbox/ui/components/sidebar";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { TooltipProvider } from "@tetherbox/ui/components/tooltip";
import { CommandPaletteProvider } from "../components/command-palette.tsx";
import { LoginScreen } from "../components/login-screen.tsx";
import { useDaemonEvents } from "../lib/live/daemon-events.ts";
import { appSettingsQueryOptions, authQueryOptions } from "../lib/queries.ts";
import { useDefaultTimezone } from "../lib/timezone.ts";

interface RootRouterContext {
  queryClient: QueryClient;
}

function RootErrorScreen({ error }: ErrorComponentProps) {
  const router = useRouter();

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background p-4 text-center">
      <p className="text-sm font-medium">Something went wrong</p>
      <p className="max-w-md text-xs text-muted-foreground">
        {error instanceof Error ? error.message : String(error)}
      </p>
      <Button size="sm" variant="outline" onClick={() => void router.invalidate()}>
        Retry
      </Button>
    </div>
  );
}

function CloseMobileSidebarOnNavigate({ href }: { href: string }) {
  const { setOpenMobile } = useSidebar();

  useEffect(() => {
    setOpenMobile(false);
  }, [href, setOpenMobile]);

  return null;
}

function RootLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const href = useRouterState({ select: (state) => state.location.href });
  const authQuery = useQuery(authQueryOptions);
  const authenticated = authQuery.data?.authenticated === true;
  const settingsQuery = useQuery({ ...appSettingsQueryOptions, enabled: authenticated });
  const isOnboardingRoute = pathname === "/onboarding";

  useDaemonEvents(authenticated);
  useDefaultTimezone(settingsQuery.data);

  if (authQuery.isPending || (authenticated && settingsQuery.data === undefined)) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <TooltipProvider>
        <LoginScreen />
      </TooltipProvider>
    );
  }

  if (isOnboardingRoute) {
    return (
      <TooltipProvider>
        <Outlet />
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <SidebarProvider className="h-svh overflow-hidden">
        <CommandPaletteProvider>
          <CloseMobileSidebarOnNavigate href={href} />
          <Outlet />
        </CommandPaletteProvider>
      </SidebarProvider>
    </TooltipProvider>
  );
}

export const Route = createRootRouteWithContext<RootRouterContext>()({
  beforeLoad: async ({ context, location }) => {
    const auth = await context.queryClient.ensureQueryData({ ...authQueryOptions, retry: 2 });

    if (!auth.authenticated) {
      return;
    }

    const settings = await context.queryClient.ensureQueryData({
      ...appSettingsQueryOptions,
      retry: 2,
    });

    if (settings.onboarding.step !== "completed" && location.pathname !== "/onboarding") {
      throw redirect({ to: "/onboarding" });
    }

    if (settings.onboarding.step === "completed" && location.pathname === "/onboarding") {
      throw redirect({ to: "/" });
    }
  },
  component: RootLayout,
  errorComponent: RootErrorScreen,
});
