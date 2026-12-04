import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { ProfileSummary, SessionRecord } from "@tetherbox/core/app";
import { MessageSquarePlusIcon, PlusIcon, SunMoonIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@tetherbox/ui/components/command";
import {
  formatDraftPreview,
  hasDraftContent,
  listNewSessionDrafts,
  resolveDraftProfile,
  useDrafts,
} from "../lib/drafts.ts";
import { activeSessionsQueryOptions, profilesQueryOptions } from "../lib/queries.ts";
import { useProfileNavigation } from "./profile-manager/use-profile-navigation.ts";
import { SETTINGS_NAV } from "./settings/types.ts";
import { useOpenSettings } from "./settings/use-open-settings.ts";
import { useTheme } from "./theme-provider.tsx";

const RECENT_LIMIT = 5;

const OpenCommandPaletteContext = createContext<() => void>(() => undefined);

export function useOpenCommandPalette() {
  return use(OpenCommandPaletteContext);
}

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const profilesQuery = useQuery(profilesQueryOptions);
  const sessionsQuery = useQuery(activeSessionsQueryOptions);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <OpenCommandPaletteContext value={() => setOpen(true)}>
      {children}
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        profiles={profilesQuery.data?.profiles ?? []}
        sessions={sessionsQuery.data ?? []}
      />
    </OpenCommandPaletteContext>
  );
}

function CommandPalette({
  open,
  onOpenChange,
  profiles,
  sessions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profiles: readonly ProfileSummary[];
  sessions: readonly SessionRecord[];
}) {
  const navigate = useNavigate();
  const profileNav = useProfileNavigation();
  const openSettings = useOpenSettings();
  const { theme, setTheme } = useTheme();
  const drafts = useDrafts();
  const [query, setQuery] = useState("");
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
  const newDrafts = listNewSessionDrafts(drafts);
  const listedSessions = (
    query === ""
      ? sessions.toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      : sessions
  ).slice(0, query === "" ? RECENT_LIMIT : undefined);

  const run = (action: () => void) => {
    onOpenChange(false);
    setQuery("");
    action();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);

        if (!next) {
          setQuery("");
        }
      }}
      title="Search"
      description="Search conversations, profiles, and settings"
      className="sm:max-w-xl"
    >
      <Command>
        <CommandInput
          placeholder="Search conversations, profiles, settings"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList>
          <CommandEmpty>No matches.</CommandEmpty>

          {newDrafts.length > 0 && (
            <>
              <CommandGroup heading="Drafts">
                {newDrafts.map((draft) => {
                  const profile = resolveDraftProfile(draft, profileById, profiles[0]);
                  const preview = formatDraftPreview(draft);

                  return (
                    <CommandItem
                      key={draft.id}
                      value={`draft ${draft.id} ${preview} ${profile?.name ?? ""}`}
                      onSelect={() =>
                        run(
                          () =>
                            void navigate({
                              to: "/",
                              search: {
                                draft: draft.id,
                                ...(profile !== undefined ? { profile: profile.id } : {}),
                              },
                            }),
                        )
                      }
                    >
                      {profile !== undefined && <Buddy {...profile.buddy} size={20} />}
                      <span className="truncate">{preview}</span>
                      {profile !== undefined && (
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                          {profile.name}
                        </span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          {listedSessions.length > 0 && (
            <>
              <CommandGroup heading={query === "" ? "Recent conversations" : "Conversations"}>
                {listedSessions.map((session) => {
                  const profile = profileById.get(session.profileId);
                  const hasDraft = hasDraftContent(drafts.sessions.get(session.id));

                  return (
                    <CommandItem
                      key={session.id}
                      value={`session ${session.id} ${session.title} ${profile?.name ?? ""}${hasDraft ? " draft" : ""}`}
                      onSelect={() =>
                        run(
                          () =>
                            void navigate({
                              to: "/sessions/$sessionId",
                              params: { sessionId: session.id },
                            }),
                        )
                      }
                    >
                      {profile !== undefined && <Buddy {...profile.buddy} size={20} />}
                      <span className="truncate">{session.title}</span>
                      {(hasDraft || profile !== undefined) && (
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                          {hasDraft && (
                            <span className="font-medium text-foreground/80">Draft</span>
                          )}
                          {hasDraft && profile !== undefined && " · "}
                          {profile?.name}
                        </span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          {profiles.length > 0 && (
            <>
              <CommandGroup heading="Profiles">
                {profiles.flatMap((profile) => [
                  <CommandItem
                    key={`${profile.id}-new`}
                    value={`new conversation in ${profile.name} ${profile.id}`}
                    onSelect={() =>
                      run(() => void navigate({ to: "/", search: { profile: profile.id } }))
                    }
                  >
                    <Buddy {...profile.buddy} size={20} />
                    <span>New conversation in {profile.name}</span>
                  </CommandItem>,
                  <CommandItem
                    key={`${profile.id}-settings`}
                    value={`manage ${profile.name} ${profile.id} profile settings`}
                    onSelect={() => run(() => profileNav.openManager(profile.id))}
                  >
                    <Buddy {...profile.buddy} size={20} />
                    <span>Manage {profile.name}</span>
                  </CommandItem>,
                ])}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          <CommandGroup heading="Actions">
            <CommandItem
              value="new conversation"
              onSelect={() => run(() => void navigate({ to: "/" }))}
            >
              <MessageSquarePlusIcon />
              <span>New conversation</span>
            </CommandItem>
            <CommandItem value="new profile create" onSelect={() => run(profileNav.openCreate)}>
              <PlusIcon />
              <span>New profile</span>
            </CommandItem>
            <CommandItem
              value="toggle theme dark light"
              onSelect={() => run(() => setTheme(theme === "dark" ? "light" : "dark"))}
            >
              <SunMoonIcon />
              <span>Toggle theme</span>
            </CommandItem>
          </CommandGroup>

          <CommandSeparator />

          <CommandGroup heading="Settings">
            {SETTINGS_NAV.map(({ tab, label, Icon }) => (
              <CommandItem
                key={tab}
                value={`settings ${label}`}
                onSelect={() => run(() => openSettings(tab))}
              >
                <Icon />
                <span>{label}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
