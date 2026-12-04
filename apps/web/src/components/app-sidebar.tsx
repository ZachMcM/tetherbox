import type { ReactElement, ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import type { ProfileSummary, SessionRecord } from "@tetherbox/core/app";
import {
  ArchiveIcon,
  BlocksIcon,
  ClockIcon,
  PencilLineIcon,
  PlusIcon,
  SearchIcon,
  CogIcon,
  Trash2Icon,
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
import {
  deleteNewSessionDraft,
  formatDraftPreview,
  hasDraftContent,
  listNewSessionDrafts,
  resolveDraftProfile,
  useDrafts,
  type NewSessionDraft,
} from "../lib/drafts.ts";
import { EMPTY_SESSION_FILTER, usePreferences, type SessionFilter } from "../lib/preferences.ts";
import { activeSessionsQueryOptions, profilesQueryOptions } from "../lib/queries.ts";
import { useSetSessionArchived } from "../lib/session-archive.ts";
import {
  groupSessionsByDay,
  matchesNewDraftFilter,
  matchesSessionFilter,
} from "../lib/session-list.ts";
import { useOpenCommandPalette } from "./command-palette.tsx";
import {
  SessionFilterPopover,
  STATUS_FILTER_LABELS,
  TRIGGER_KIND_FILTER_LABELS,
  UPDATED_WITHIN_LABELS,
} from "./session-filter-popover.tsx";
import { TetherboxWordmark } from "./tetherbox-wordmark.tsx";

function SessionStatusMark({ session, hasDraft }: { session: SessionRecord; hasDraft: boolean }) {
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

  if (hasDraft) {
    return (
      <span title="Draft" className="flex items-center justify-center">
        <PencilLineIcon className={iconClass} aria-label="Draft" />
      </span>
    );
  }

  switch (session.triggerKind) {
    case "cron":
      return <ClockIcon className={iconClass} />;
    case "webhook":
      return <WebhookIcon className={iconClass} />;
    case "user":
      return null;
    default: {
      const exhaustive: never = session.triggerKind;

      return exhaustive;
    }
  }
}

function SidebarRow({
  link,
  profile,
  title,
  subtitle,
  isActive,
  status,
  actionLabel,
  actionIcon,
  actionDisabled = false,
  onAction,
}: {
  link: ReactElement;
  profile: ProfileSummary | undefined;
  title: string;
  subtitle: ReactNode;
  isActive: boolean;
  status: ReactNode;
  actionLabel: string;
  actionIcon: ReactNode;
  actionDisabled?: boolean;
  onAction: () => void;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="lg"
        isActive={isActive}
        className="gap-2.5 pr-10! group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground max-md:pr-16!"
        render={link}
      >
        {profile !== undefined && <Buddy {...profile.buddy} size={28} />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{title}</span>
          {subtitle !== null && subtitle !== undefined && (
            <span className="truncate text-xs font-normal text-muted-foreground">{subtitle}</span>
          )}
        </span>
      </SidebarMenuButton>
      <span className="pointer-events-none absolute top-1/2 right-8 flex size-5 -translate-y-1/2 items-center justify-center transition-opacity duration-200 ease-out md:right-2 md:group-hover/menu-item:opacity-0 md:group-has-focus-visible/menu-item:opacity-0">
        {status}
      </span>
      <SidebarMenuAction
        aria-label={actionLabel}
        title={actionLabel}
        disabled={actionDisabled}
        className="top-1/2! right-2 -translate-y-1/2 text-muted-foreground! transition-[opacity,color] duration-200 ease-out group-hover/menu-item:opacity-100 group-has-focus-visible/menu-item:opacity-100 hover:bg-transparent md:opacity-0 hover:text-sidebar-foreground/80! [&>svg]:size-3.5"
        onClick={onAction}
      >
        {actionIcon}
      </SidebarMenuAction>
    </SidebarMenuItem>
  );
}

function DraftRow({
  draft,
  profile,
  isActive,
  isSubmitting,
  onDiscard,
}: {
  draft: NewSessionDraft;
  profile: ProfileSummary | undefined;
  isActive: boolean;
  isSubmitting: boolean;
  onDiscard: () => void;
}) {
  return (
    <SidebarRow
      link={
        <Link
          to="/"
          search={{
            draft: draft.id,
            ...(profile !== undefined ? { profile: profile.id } : {}),
          }}
        />
      }
      profile={profile}
      title={formatDraftPreview(draft)}
      subtitle={profile?.name ?? "Draft"}
      isActive={isActive}
      status={
        isSubmitting ? (
          <Spinner className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <span title="Draft" className="flex items-center justify-center">
            <PencilLineIcon
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-label="Draft"
            />
          </span>
        )
      }
      actionLabel="Discard draft"
      actionIcon={<Trash2Icon />}
      actionDisabled={isSubmitting}
      onAction={onDiscard}
    />
  );
}

function SessionRow({
  session,
  profile,
  isActive,
  hasDraft,
  onArchive,
}: {
  session: SessionRecord;
  profile: ProfileSummary | undefined;
  isActive: boolean;
  hasDraft: boolean;
  onArchive: () => void;
}) {
  return (
    <SidebarRow
      link={<Link to="/sessions/$sessionId" params={{ sessionId: session.id }} />}
      profile={profile}
      title={session.title}
      subtitle={
        hasDraft || profile !== undefined ? (
          <>
            {hasDraft && <span className="font-medium text-foreground/80">Draft</span>}
            {hasDraft && profile !== undefined && " · "}
            {profile?.name}
          </>
        ) : null
      }
      isActive={isActive}
      status={<SessionStatusMark session={session} hasDraft={hasDraft} />}
      actionLabel="Archive conversation"
      actionIcon={<ArchiveIcon />}
      onAction={onArchive}
    />
  );
}

function ActiveFilterChips({
  filter,
  profiles,
  onChange,
}: {
  filter: SessionFilter;
  profiles: readonly ProfileSummary[];
  onChange: (next: SessionFilter) => void;
}) {
  const chips = [
    ...filter.profileIds.flatMap((id) => {
      const profile = profiles.find((entry) => entry.id === id);

      return profile === undefined
        ? []
        : [
            {
              key: `profile-${id}`,
              label: profile.name,
              buddy: profile.buddy,
              remove: () =>
                onChange({
                  ...filter,
                  profileIds: filter.profileIds.filter((entry) => entry !== id),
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
  const homeSearch = useSearch({ from: "/_app/", shouldThrow: false });
  const activeDraftId = pathname === "/" ? homeSearch?.draft : undefined;
  const { preferences, updatePreferences } = usePreferences();
  const drafts = useDrafts();
  const openCommandPalette = useOpenCommandPalette();
  const profilesQuery = useQuery(profilesQueryOptions);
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

  const discardNewDraft = (draftId: string) => {
    if (drafts.submittingNewDrafts.has(draftId)) {
      return;
    }

    deleteNewSessionDraft(draftId);

    if (pathname === "/" && activeDraftId === draftId) {
      void navigate({
        to: "/",
        search: homeSearch?.profile !== undefined ? { profile: homeSearch.profile } : {},
        replace: true,
      });
    }
  };

  const profiles = profilesQuery.data?.profiles ?? [];
  const sessions = sessionsQuery.data ?? [];
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const storedFilter = preferences.sessionFilter;
  const filter = profilesQuery.isSuccess
    ? {
        ...storedFilter,
        profileIds: storedFilter.profileIds.filter((id) =>
          profiles.some((profile) => profile.id === id),
        ),
      }
    : storedFilter;
  const setFilter = (sessionFilter: SessionFilter) => updatePreferences({ sessionFilter });
  const now = new Date();
  const newDrafts = listNewSessionDrafts(drafts);
  const visibleNewDrafts = newDrafts.filter((draft) =>
    matchesNewDraftFilter(
      draft,
      resolveDraftProfile(draft, profileById, profiles[0])?.id,
      filter,
      now,
    ),
  );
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
              profiles={profiles}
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
          disabled={profiles.length === 0}
        >
          <PlusIcon data-icon="inline-start" />
          <span>New conversation</span>
        </Button>
        <ActiveFilterChips filter={filter} profiles={profiles} onChange={setFilter} />
      </SidebarHeader>

      <SidebarContent>
        {visibleNewDrafts.length > 0 && (
          <SidebarGroup className="py-1">
            <SidebarGroupLabel>Drafts</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {visibleNewDrafts.map((draft) => (
                  <DraftRow
                    key={draft.id}
                    draft={draft}
                    profile={resolveDraftProfile(draft, profileById, profiles[0])}
                    isActive={pathname === "/" && activeDraftId === draft.id}
                    isSubmitting={drafts.submittingNewDrafts.has(draft.id)}
                    onDiscard={() => discardNewDraft(draft.id)}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        {(sessions.length > 0 || newDrafts.length > 0) &&
          dayGroups.length === 0 &&
          visibleNewDrafts.length === 0 && (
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
                    profile={profileById.get(session.profileId)}
                    isActive={pathname === `/sessions/${session.id}`}
                    hasDraft={hasDraftContent(drafts.sessions.get(session.id))}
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
