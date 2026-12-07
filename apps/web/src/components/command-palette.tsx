import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { BotSummary, SessionRecord } from "@tetherbox/core/app";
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
  CommandShortcut,
} from "@tetherbox/ui/components/command";
import {
  activeSessionsQueryOptions,
  botsQueryOptions,
  sessionSearchQueryOptions,
} from "../lib/queries.ts";
import { useDebouncedValue } from "../lib/use-debounced-value.ts";
import { useBotNavigation } from "./bot-manager/use-bot-navigation.ts";
import { SETTINGS_NAV } from "./settings/types.ts";
import { useOpenSettings } from "./settings/use-open-settings.ts";
import { useTheme } from "./theme-provider.tsx";

const RECENT_LIMIT = 5;
const MESSAGE_SEARCH_MIN_LENGTH = 2;
const MESSAGE_SEARCH_DEBOUNCE_MS = 250;

const OpenCommandPaletteContext = createContext<() => void>(() => undefined);

export function useOpenCommandPalette() {
  return use(OpenCommandPaletteContext);
}

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const botsQuery = useQuery(botsQueryOptions);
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
        bots={botsQuery.data?.bots ?? []}
        sessions={sessionsQuery.data ?? []}
      />
    </OpenCommandPaletteContext>
  );
}

function CommandPalette({
  open,
  onOpenChange,
  bots,
  sessions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bots: readonly BotSummary[];
  sessions: readonly SessionRecord[];
}) {
  const navigate = useNavigate();
  const botNav = useBotNavigation();
  const openSettings = useOpenSettings();
  const { theme, setTheme } = useTheme();
  const [query, setQuery] = useState("");
  const trimmedQuery = query.trim();
  const messageQuery = useDebouncedValue(trimmedQuery, MESSAGE_SEARCH_DEBOUNCE_MS);
  const messageSearch = useQuery({
    ...sessionSearchQueryOptions(messageQuery),
    enabled: open && messageQuery.length >= MESSAGE_SEARCH_MIN_LENGTH,
    placeholderData: keepPreviousData,
  });
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  const messageMatches =
    trimmedQuery.length >= MESSAGE_SEARCH_MIN_LENGTH
      ? (messageSearch.data?.matches ?? []).flatMap((match) => {
          const session = sessionById.get(match.sessionId);

          return session === undefined ? [] : [{ session, snippet: match.snippet }];
        })
      : [];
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

  const openSession = (sessionId: SessionRecord["id"]) =>
    run(() => void navigate({ to: "/sessions/$sessionId", params: { sessionId } }));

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
      description="Search conversations, messages, bots, and settings"
      className="sm:max-w-xl"
    >
      <Command>
        <CommandInput
          placeholder="Search conversations, bots, settings"
          value={query}
          onValueChange={setQuery}
        />
        <CommandList className="max-h-[min(60vh,480px)]">
          <CommandEmpty>No matches.</CommandEmpty>

          {listedSessions.length > 0 && (
            <>
              <CommandGroup heading={query === "" ? "Recent conversations" : "Conversations"}>
                {listedSessions.map((session) => {
                  const bot = botById.get(session.botId);

                  return (
                    <CommandItem
                      key={session.id}
                      value={`session ${session.id} ${session.title} ${bot?.name ?? ""}`}
                      onSelect={() => openSession(session.id)}
                    >
                      {bot !== undefined && <Buddy {...bot.buddy} size={20} />}
                      <span className="truncate">{session.title}</span>
                      {bot !== undefined && (
                        <CommandShortcut className="shrink-0 tracking-normal">
                          {bot.name}
                        </CommandShortcut>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          {messageMatches.length > 0 && (
            <>
              <CommandGroup heading="Messages">
                {messageMatches.map(({ session, snippet }) => {
                  const bot = botById.get(session.botId);

                  return (
                    <CommandItem
                      key={session.id}
                      value={`${session.id}-message ${snippet}`}
                      onSelect={() => openSession(session.id)}
                    >
                      {bot !== undefined && <Buddy {...bot.buddy} size={20} />}
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate">{session.title}</span>
                        <span className="truncate text-xs text-muted-foreground">{snippet}</span>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
              <CommandSeparator />
            </>
          )}

          {bots.length > 0 && (
            <>
              <CommandGroup heading="Bots">
                {bots.flatMap((bot) => [
                  <CommandItem
                    key={`${bot.id}-new`}
                    value={`new conversation with ${bot.name} ${bot.id}`}
                    onSelect={() => run(() => void navigate({ to: "/", search: { bot: bot.id } }))}
                  >
                    <Buddy {...bot.buddy} size={20} />
                    <span>New conversation with {bot.name}</span>
                  </CommandItem>,
                  <CommandItem
                    key={`${bot.id}-settings`}
                    value={`manage ${bot.name} ${bot.id} bot settings`}
                    onSelect={() => run(() => botNav.openManager(bot.id))}
                  >
                    <Buddy {...bot.buddy} size={20} />
                    <span>Manage {bot.name}</span>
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
            <CommandItem value="new bot create" onSelect={() => run(botNav.openCreate)}>
              <PlusIcon />
              <span>New bot</span>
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
