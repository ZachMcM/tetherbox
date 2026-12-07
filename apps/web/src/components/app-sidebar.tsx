import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import type { BotSummary, SessionRecord } from "@tetherbox/core/app";
import {
  ArchiveIcon,
  BlocksIcon,
  BotIcon,
  MessageCircleIcon,
  ClockIcon,
  PlusIcon,
  SearchIcon,
  CogIcon,
  WebhookIcon,
  XIcon,
} from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@tetherbox/ui/components/sidebar";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { EMPTY_SESSION_FILTER, usePreferences, type SessionFilter } from "../lib/preferences.ts";
import { activeSessionsQueryOptions, botsQueryOptions } from "../lib/queries.ts";
import { useSetSessionArchived } from "../lib/session-archive.ts";
import { groupSessionsByDay, matchesSessionFilter } from "../lib/session-list.ts";
import { useOpenCommandPalette } from "./command-palette.tsx";
import {
  SessionFilterPopover,
  STATUS_FILTER_LABELS,
  TRIGGER_KIND_FILTER_LABELS,
  UPDATED_WITHIN_LABELS,
} from "./session-filter-popover.tsx";
import { TetherboxWordmark } from "./tetherbox-wordmark.tsx";

function SessionStatusMark({ session }: { session: SessionRecord }) {
  if (session.status === "running") {
    return <Spinner className="size-3.5 shrink-0 text-muted-foreground" />;
  }

  if (session.status === "error") {
    return <span className="size-2 shrink-0 rounded-full bg-destructive" title="Last run failed" />;
  }

  if (session.unreadAlert) {
    return <span className="size-2 shrink-0 rounded-full bg-primary" title="Unread" />;
  }

  const iconClass = "size-3.5 shrink-0 text-muted-foreground";

  switch (session.triggerKind) {
    case "cron":
      return <ClockIcon className={iconClass} />;
    case "webhook":
      return <WebhookIcon className={iconClass} />;
    case "agent":
      return <BotIcon className={iconClass} />;
    case "channel":
      return <MessageCircleIcon className={iconClass} />;
    case "user":
      return null;
    default: {
      const exhaustive: never = session.triggerKind;

      return exhaustive;
    }
  }
}

function SessionRow({
  session,
  bot,
  isActive,
  onArchive,
}: {
  session: SessionRecord;
  bot: BotSummary | undefined;
  isActive: boolean;
  onArchive: () => void;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="lg"
        isActive={isActive}
        className="gap-2.5 pr-10! group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground max-md:pr-16!"
        render={<Link to="/sessions/$sessionId" params={{ sessionId: session.id }} />}
      >
        {bot !== undefined && <Buddy {...bot.buddy} size={28} />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{session.title}</span>
          {bot !== undefined && (
            <span className="truncate text-xs font-normal text-muted-foreground">{bot.name}</span>
          )}
        </span>
      </SidebarMenuButton>
      <span className="pointer-events-none absolute top-1/2 right-8 flex size-5 -translate-y-1/2 items-center justify-center transition-opacity duration-200 ease-out md:right-2 md:group-hover/menu-item:opacity-0 md:group-has-focus-visible/menu-item:opacity-0">
        <SessionStatusMark session={session} />
      </span>
      <SidebarMenuAction
        aria-label="Archive conversation"
        title="Archive conversation"
        className="top-1/2! right-2 -translate-y-1/2 text-muted-foreground! transition-[opacity,color] duration-200 ease-out group-hover/menu-item:opacity-100 group-has-focus-visible/menu-item:opacity-100 hover:bg-transparent md:opacity-0 hover:text-sidebar-foreground/80! [&>svg]:size-3.5"
        onClick={onArchive}
      >
        <ArchiveIcon />
      </SidebarMenuAction>
    </SidebarMenuItem>
  );
}

function ActiveFilterChips({
  filter,
  bots,
  onChange,
}: {
  filter: SessionFilter;
  bots: readonly BotSummary[];
  onChange: (next: SessionFilter) => void;
}) {
  const chips = [
    ...filter.botIds.flatMap((id) => {
      const bot = bots.find((entry) => entry.id === id);

      return bot === undefined
        ? []
        : [
            {
              key: `bot-${id}`,
              label: bot.name,
              buddy: bot.buddy,
              remove: () =>
                onChange({
                  ...filter,
                  botIds: filter.botIds.filter((entry) => entry !== id),
                }),
            },
          ];
    }),
    ...(filter.updatedWithin === "any"
      ? []
      : [
          {
            key: "updated",
            label: UPDATED_WITHIN_LABELS[filter.updatedWithin],
            buddy: undefined,
            remove: () => onChange({ ...filter, updatedWithin: "any" }),
          },
        ]),
    ...filter.triggerKinds.map((kind) => ({
      key: `type-${kind}`,
      label: TRIGGER_KIND_FILTER_LABELS[kind],
      buddy: undefined,
      remove: () =>
        onChange({
          ...filter,
          triggerKinds: filter.triggerKinds.filter((entry) => entry !== kind),
        }),
    })),
    ...filter.statuses.map((status) => ({
      key: `status-${status}`,
      label: STATUS_FILTER_LABELS[status],
      buddy: undefined,
      remove: () =>
        onChange({ ...filter, statuses: filter.statuses.filter((entry) => entry !== status) }),
    })),
  ];

  if (chips.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {chips.map((chip) => (
        <Button
          key={chip.key}
          variant="secondary"
          size="xs"
          className="rounded-full pr-1"
          onClick={chip.remove}
          aria-label={`Remove ${chip.label} filter`}
        >
          {chip.buddy !== undefined && <Buddy {...chip.buddy} size={16} animated={false} />}
          <span>{chip.label}</span>
          <XIcon className="text-muted-foreground" />
        </Button>
      ))}
      <Button
        variant="ghost"
        size="xs"
        className="text-muted-foreground"
        onClick={() => onChange(EMPTY_SESSION_FILTER)}
      >
        Clear
      </Button>
    </div>
  );
}

export function AppSidebar() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { preferences, updatePreferences } = usePreferences();
  const openCommandPalette = useOpenCommandPalette();
  const botsQuery = useQuery(botsQueryOptions);
  const sessionsQuery = useQuery(activeSessionsQueryOptions);

  const setArchived = useSetSessionArchived();
  const archiveSession = (session: SessionRecord) => {
    setArchived.mutate(
      { sessionId: session.id, archived: true },
      {
        onSuccess: () => {
          if (pathname === `/sessions/${session.id}`) {
            void navigate({ to: "/" });
          }
        },
      },
    );
  };

  const bots = botsQuery.data?.bots ?? [];
  const sessions = sessionsQuery.data ?? [];
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const storedFilter = preferences.sessionFilter;
  const filter = botsQuery.isSuccess
    ? {
        ...storedFilter,
        botIds: storedFilter.botIds.filter((id) => bots.some((bot) => bot.id === id)),
      }
    : storedFilter;
  const setFilter = (sessionFilter: SessionFilter) => updatePreferences({ sessionFilter });
  const now = new Date();
  const visibleSessions = sessions.filter((session) => matchesSessionFilter(session, filter, now));
  const dayGroups = groupSessionsByDay(visibleSessions, now);

  return (
    <Sidebar>
      <SidebarHeader className="gap-2 px-3 pt-3">
        <div className="flex h-8 items-center justify-between pl-1.5">
          <TetherboxWordmark className="text-base" />
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Search"
              className="text-sidebar-foreground/75"
              onClick={openCommandPalette}
            >
              <SearchIcon />
            </Button>
            <SessionFilterPopover
              bots={bots}
              sessions={sessions}
              filter={filter}
              visibleCount={visibleSessions.length}
              onChange={setFilter}
            />
          </div>
        </div>
        <Button
          className="w-full justify-start"
          onClick={() => void navigate({ to: "/" })}
          disabled={bots.length === 0}
        >
          <PlusIcon data-icon="inline-start" />
          <span>New conversation</span>
        </Button>
        <ActiveFilterChips filter={filter} bots={bots} onChange={setFilter} />
      </SidebarHeader>

      <SidebarContent>
        {sessionsQuery.isSuccess && sessions.length === 0 && (
          <div className="px-4 py-2 text-xs text-muted-foreground">No conversations yet.</div>
        )}
        {sessions.length > 0 && dayGroups.length === 0 && (
          <div className="px-4 py-2 text-xs text-muted-foreground">
            No conversations match these filters.
          </div>
        )}
        {dayGroups.map((group) => (
          <SidebarGroup key={group.label} className="py-1">
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.sessions.map((session) => (
                  <SessionRow
                    key={session.id}
                    session={session}
                    bot={botById.get(session.botId)}
                    isActive={pathname === `/sessions/${session.id}`}
                    onArchive={() => archiveSession(session)}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith("/integrations")}
              onClick={() => void navigate({ to: "/integrations" })}
            >
              <BlocksIcon className="size-4" />
              <span>Integrations</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname.startsWith("/settings")}
              onClick={() => void navigate({ to: "/settings" })}
            >
              <CogIcon className="size-4" />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
