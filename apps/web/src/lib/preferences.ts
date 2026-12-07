import { sessionTriggerKindSchema, type SessionTriggerKind } from "@tetherbox/core/app";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "tetherbox-preferences";

export const TOOL_CALL_DISPLAY_MODES = ["show-all", "hide-successful", "hide-all", "zen"] as const;
export type ToolCallDisplayMode = (typeof TOOL_CALL_DISPLAY_MODES)[number];
export type SendShortcut = "enter" | "mod-enter";

export const TRANSCRIPT_TEXT_SIZES = ["small", "medium", "large"] as const;
export type TranscriptTextSize = (typeof TRANSCRIPT_TEXT_SIZES)[number];

export const TEXT_SIZE_CLASS = {
  small: "text-sm",
  medium: "text-base",
  large: "text-lg",
} as const satisfies Record<TranscriptTextSize, string>;

export const UPDATED_WITHIN_OPTIONS = ["any", "today", "7d", "30d"] as const;
export type UpdatedWithin = (typeof UPDATED_WITHIN_OPTIONS)[number];

export const SESSION_STATUS_FILTERS = ["running", "unread", "error"] as const;
export type SessionStatusFilter = (typeof SESSION_STATUS_FILTERS)[number];

export interface SessionFilter {
  botIds: string[];
  updatedWithin: UpdatedWithin;
  statuses: SessionStatusFilter[];
  triggerKinds: SessionTriggerKind[];
}

export const EMPTY_SESSION_FILTER: SessionFilter = {
  botIds: [],
  updatedWithin: "any",
  statuses: [],
  triggerKinds: [],
};

export interface UiPreferences {
  toolCallDisplay: ToolCallDisplayMode;
  sendShortcut: SendShortcut;
  textSize: TranscriptTextSize;
  sessionFilter: SessionFilter;
  integrationsVisited: boolean;
  channelsIntroSeen: boolean;
}

const DEFAULT_PREFERENCES: UiPreferences = {
  toolCallDisplay: "show-all",
  sendShortcut: "enter",
  textSize: "medium",
  sessionFilter: EMPTY_SESSION_FILTER,
  integrationsVisited: false,
  channelsIntroSeen: false,
};

function isUpdatedWithin(value: unknown): value is UpdatedWithin {
  return UPDATED_WITHIN_OPTIONS.some((option) => option === value);
}

function isSessionStatusFilter(value: unknown): value is SessionStatusFilter {
  return SESSION_STATUS_FILTERS.some((option) => option === value);
}

function isSessionTriggerKind(value: unknown): value is SessionTriggerKind {
  return sessionTriggerKindSchema.safeParse(value).success;
}

function parseSessionFilter(value: unknown): SessionFilter {
  if (typeof value !== "object" || value === null) {
    return EMPTY_SESSION_FILTER;
  }

  const botIds =
    "botIds" in value && Array.isArray(value.botIds)
      ? value.botIds.filter((id): id is string => typeof id === "string")
      : [];
  const updatedWithin =
    "updatedWithin" in value && isUpdatedWithin(value.updatedWithin) ? value.updatedWithin : "any";
  const statuses =
    "statuses" in value && Array.isArray(value.statuses)
      ? value.statuses.filter(isSessionStatusFilter)
      : [];
  const triggerKinds =
    "triggerKinds" in value && Array.isArray(value.triggerKinds)
      ? value.triggerKinds.filter(isSessionTriggerKind)
      : [];

  return { botIds, updatedWithin, statuses, triggerKinds };
}

function parseToolCallDisplay(value: unknown): ToolCallDisplayMode {
  return (
    TOOL_CALL_DISPLAY_MODES.find((mode) => mode === value) ?? DEFAULT_PREFERENCES.toolCallDisplay
  );
}

function parseSendShortcut(value: unknown): SendShortcut {
  return value === "enter" || value === "mod-enter" ? value : DEFAULT_PREFERENCES.sendShortcut;
}

function parseTextSize(value: unknown): TranscriptTextSize {
  return TRANSCRIPT_TEXT_SIZES.find((size) => size === value) ?? DEFAULT_PREFERENCES.textSize;
}

function readPreferences(): UiPreferences {
  if (typeof window === "undefined") {
    return DEFAULT_PREFERENCES;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (raw === null) {
      return DEFAULT_PREFERENCES;
    }

    const parsed: unknown = JSON.parse(raw);

    if (typeof parsed !== "object" || parsed === null) {
      return DEFAULT_PREFERENCES;
    }

    return {
      toolCallDisplay: parseToolCallDisplay(
        "toolCallDisplay" in parsed ? parsed.toolCallDisplay : undefined,
      ),
      sendShortcut: parseSendShortcut("sendShortcut" in parsed ? parsed.sendShortcut : undefined),
      textSize: parseTextSize("textSize" in parsed ? parsed.textSize : undefined),
      integrationsVisited: "integrationsVisited" in parsed && parsed.integrationsVisited === true,
      channelsIntroSeen: "channelsIntroSeen" in parsed && parsed.channelsIntroSeen === true,
      sessionFilter: parseSessionFilter(
        "sessionFilter" in parsed ? parsed.sessionFilter : undefined,
      ),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

let currentPreferences: UiPreferences = readPreferences();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function updatePreferences(patch: Partial<UiPreferences>): void {
  currentPreferences = { ...currentPreferences, ...patch };

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(currentPreferences));
  } catch {
    // Ignore storage write errors in private browsing.
  }

  for (const listener of listeners) {
    listener();
  }
}

export function isSendShortcutEvent(
  event: { key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean },
  shortcut: SendShortcut,
): boolean {
  if (event.key !== "Enter") {
    return false;
  }

  return shortcut === "enter"
    ? !event.shiftKey && !event.metaKey && !event.ctrlKey
    : event.metaKey || event.ctrlKey;
}

export function usePreferences(): {
  preferences: UiPreferences;
  updatePreferences: (patch: Partial<UiPreferences>) => void;
} {
  const preferences = useSyncExternalStore(
    subscribe,
    () => currentPreferences,
    () => DEFAULT_PREFERENCES,
  );

  return { preferences, updatePreferences };
}
