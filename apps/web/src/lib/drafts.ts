import { useSyncExternalStore } from "react";
import {
  modelSelectionSchema,
  profileIdSchema,
  type ModelSelection,
  type ProfileId,
  type ProfileSummary,
} from "@tetherbox/core/app";
import { modelRefsEqual } from "./model-selection.ts";

const STORAGE_KEY = "tetherbox-drafts";

export interface DraftAttachment {
  id: string;
  file: File;
  previewUrl: string | null;
}

export interface NewSessionDraft {
  id: string;
  text: string;
  profileId: ProfileId | null;
  model: ModelSelection | null;
  updatedAt: string;
  attachments: readonly DraftAttachment[];
}

export interface SessionReplyDraft {
  sessionId: string;
  text: string;
  updatedAt: string;
  attachments: readonly DraftAttachment[];
}

export interface DraftsSnapshot {
  sessions: ReadonlyMap<string, SessionReplyDraft>;
  newSessions: ReadonlyMap<string, NewSessionDraft>;
  submittingSessions: ReadonlySet<string>;
  submittingNewDrafts: ReadonlySet<string>;
}

export type DraftTarget = { kind: "new"; draftId: string } | { kind: "session"; sessionId: string };

const EMPTY_SNAPSHOT: DraftsSnapshot = {
  sessions: new Map(),
  newSessions: new Map(),
  submittingSessions: new Set(),
  submittingNewDrafts: new Set(),
};

export function hasDraftContent(
  draft: { text: string; attachments: readonly DraftAttachment[] } | undefined,
): boolean {
  return draft !== undefined && (draft.text.trim() !== "" || draft.attachments.length > 0);
}

export function listNewSessionDrafts(snapshot: DraftsSnapshot): NewSessionDraft[] {
  return Array.from(snapshot.newSessions.values())
    .filter(hasDraftContent)
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function resolveDraftProfile(
  draft: NewSessionDraft,
  profileById: ReadonlyMap<ProfileId, ProfileSummary>,
  fallbackProfile: ProfileSummary | undefined,
): ProfileSummary | undefined {
  return (
    (draft.profileId !== null ? profileById.get(draft.profileId) : undefined) ?? fallbackProfile
  );
}

export function formatDraftPreview(draft: {
  text: string;
  attachments: readonly DraftAttachment[];
}): string {
  const firstLine = draft.text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s#>*`~-]+/, "").trim())
    .find((line) => line !== "");

  if (firstLine !== undefined) {
    return firstLine.replace(/\s+/g, " ");
  }

  const collapsed = draft.text.trim().replace(/\s+/g, " ");

  if (collapsed !== "") {
    return collapsed;
  }

  const [firstAttachment] = draft.attachments;

  if (firstAttachment !== undefined) {
    return draft.attachments.length === 1
      ? firstAttachment.file.name
      : `${draft.attachments.length} attachments`;
  }

  return "New conversation";
}

export function releaseAttachmentPreviews(attachments: readonly DraftAttachment[]): void {
  for (const attachment of attachments) {
    if (attachment.previewUrl !== null) {
      URL.revokeObjectURL(attachment.previewUrl);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseTimestamp(value: unknown): string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? value
    : new Date().toISOString();
}

function parseOptional<T>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false } },
  value: unknown,
): T | null {
  const parsed = schema.safeParse(value);

  return parsed.success ? parsed.data : null;
}

function readPersistedDrafts(): DraftsSnapshot {
  if (typeof window === "undefined") {
    return EMPTY_SNAPSHOT;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (raw === null) {
      return EMPTY_SNAPSHOT;
    }

    const parsed: unknown = JSON.parse(raw);

    if (!isRecord(parsed)) {
      return EMPTY_SNAPSHOT;
    }

    const sessions = new Map<string, SessionReplyDraft>();
    const newSessions = new Map<string, NewSessionDraft>();

    if (isRecord(parsed.sessions)) {
      for (const [sessionId, entry] of Object.entries(parsed.sessions)) {
        if (
          sessionId !== "" &&
          sessionId !== "__proto__" &&
          isRecord(entry) &&
          typeof entry.text === "string" &&
          entry.text.trim() !== ""
        ) {
          sessions.set(sessionId, {
            sessionId,
            text: entry.text,
            updatedAt: parseTimestamp(entry.updatedAt),
            attachments: [],
          });
        }
      }
    }

    if (isRecord(parsed.newSessions)) {
      for (const [id, entry] of Object.entries(parsed.newSessions)) {
        if (
          id !== "" &&
          id !== "__proto__" &&
          isRecord(entry) &&
          typeof entry.text === "string" &&
          entry.text.trim() !== ""
        ) {
          newSessions.set(id, {
            id,
            text: entry.text,
            profileId: parseOptional(profileIdSchema, entry.profileId),
            model: parseOptional(modelSelectionSchema, entry.model),
            updatedAt: parseTimestamp(entry.updatedAt),
            attachments: [],
          });
        }
      }
    }

    return {
      sessions,
      newSessions,
      submittingSessions: new Set(),
      submittingNewDrafts: new Set(),
    };
  } catch {
    return EMPTY_SNAPSHOT;
  }
}

function persistDrafts(snapshot: DraftsSnapshot): void {
  if (typeof window === "undefined") {
    return;
  }

  const sessions: Array<[string, { text: string; updatedAt: string }]> = [];
  const newSessions: Array<
    [
      string,
      {
        text: string;
        profileId: ProfileId | null;
        model: ModelSelection | null;
        updatedAt: string;
      },
    ]
  > = [];

  for (const [sessionId, entry] of snapshot.sessions) {
    if (entry.text.trim() !== "") {
      sessions.push([sessionId, { text: entry.text, updatedAt: entry.updatedAt }]);
    }
  }

  for (const [id, entry] of snapshot.newSessions) {
    if (entry.text.trim() !== "") {
      newSessions.push([
        id,
        {
          text: entry.text,
          profileId: entry.profileId,
          model: entry.model,
          updatedAt: entry.updatedAt,
        },
      ]);
    }
  }

  try {
    if (sessions.length === 0 && newSessions.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          sessions: Object.fromEntries(sessions),
          newSessions: Object.fromEntries(newSessions),
        }),
      );
    }
  } catch {
    // Ignore storage write errors in private browsing or quota limits.
  }
}

let currentSnapshot: DraftsSnapshot = readPersistedDrafts();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function commit(next: DraftsSnapshot, persist = true): void {
  currentSnapshot = next;

  if (persist) {
    persistDrafts(next);
  }

  for (const listener of listeners) {
    listener();
  }
}

function sameModel(a: ModelSelection | null, b: ModelSelection | null): boolean {
  if (a === b) {
    return true;
  }

  if (a === null || b === null) {
    return false;
  }

  return modelRefsEqual(a, b) && a.effort === b.effort;
}

function withMapEntry<T>(map: ReadonlyMap<string, T>, key: string, value: T): Map<string, T> {
  const next = new Map(map);

  next.set(key, value);

  return next;
}

function withoutMapEntry<T>(map: ReadonlyMap<string, T>, key: string): Map<string, T> {
  const next = new Map(map);

  next.delete(key);

  return next;
}

function withSetMember(set: ReadonlySet<string>, value: string, present: boolean): Set<string> {
  const next = new Set(set);

  if (present) {
    next.add(value);
  } else {
    next.delete(value);
  }

  return next;
}

function removeAttachmentsFromMap<
  T extends { text: string; attachments: readonly DraftAttachment[] },
>(map: ReadonlyMap<string, T>, key: string, ids: readonly string[]): Map<string, T> | undefined {
  const existing = map.get(key);

  if (existing === undefined) {
    return undefined;
  }

  const idSet = new Set(ids);
  const removed = existing.attachments.filter((attachment) => idSet.has(attachment.id));

  if (removed.length === 0) {
    return undefined;
  }

  releaseAttachmentPreviews(removed);
  const remaining = existing.attachments.filter((attachment) => !idSet.has(attachment.id));

  return remaining.length === 0 && existing.text.trim() === ""
    ? withoutMapEntry(map, key)
    : withMapEntry(map, key, { ...existing, attachments: remaining });
}

export function setDraftSubmitting(target: DraftTarget, submitting: boolean): void {
  switch (target.kind) {
    case "session": {
      if (currentSnapshot.submittingSessions.has(target.sessionId) === submitting) {
        return;
      }

      commit(
        {
          ...currentSnapshot,
          submittingSessions: withSetMember(
            currentSnapshot.submittingSessions,
            target.sessionId,
            submitting,
          ),
        },
        false,
      );

      return;
    }

    case "new": {
      if (currentSnapshot.submittingNewDrafts.has(target.draftId) === submitting) {
        return;
      }

      commit(
        {
          ...currentSnapshot,
          submittingNewDrafts: withSetMember(
            currentSnapshot.submittingNewDrafts,
            target.draftId,
            submitting,
          ),
        },
        false,
      );

      return;
    }

    default: {
      const exhaustive: never = target;

      return exhaustive;
    }
  }
}

export function setSessionDraftText(sessionId: string, text: string): void {
  const existing = currentSnapshot.sessions.get(sessionId);
  const hasText = text.trim() !== "";
  const existingAttachments = existing?.attachments ?? [];

  if (!hasText && existingAttachments.length === 0) {
    if (existing !== undefined) {
      commit({
        ...currentSnapshot,
        sessions: withoutMapEntry(currentSnapshot.sessions, sessionId),
      });
    }

    return;
  }

  const normalizedText = hasText ? text : "";

  if (existing !== undefined && existing.text === normalizedText) {
    return;
  }

  commit({
    ...currentSnapshot,
    sessions: withMapEntry(currentSnapshot.sessions, sessionId, {
      sessionId,
      text: normalizedText,
      updatedAt: new Date().toISOString(),
      attachments: existingAttachments,
    }),
  });
}

export function clearSessionDraft(sessionId: string): void {
  const existing = currentSnapshot.sessions.get(sessionId);

  if (existing === undefined) {
    return;
  }

  releaseAttachmentPreviews(existing.attachments);
  commit({ ...currentSnapshot, sessions: withoutMapEntry(currentSnapshot.sessions, sessionId) });
}

export function upsertNewSessionDraft(input: {
  draftId: string;
  text: string;
  profileId: ProfileId | null;
  model: ModelSelection | null;
}): boolean {
  const existing = currentSnapshot.newSessions.get(input.draftId);
  const hasText = input.text.trim() !== "";
  const existingAttachments = existing?.attachments ?? [];

  if (!hasText && existingAttachments.length === 0) {
    if (existing !== undefined) {
      commit({
        ...currentSnapshot,
        newSessions: withoutMapEntry(currentSnapshot.newSessions, input.draftId),
      });
    }

    return false;
  }

  const normalizedText = hasText ? input.text : "";

  if (
    existing !== undefined &&
    existing.text === normalizedText &&
    existing.profileId === input.profileId &&
    sameModel(existing.model, input.model)
  ) {
    return true;
  }

  commit({
    ...currentSnapshot,
    newSessions: withMapEntry(currentSnapshot.newSessions, input.draftId, {
      id: input.draftId,
      text: normalizedText,
      profileId: input.profileId,
      model: input.model,
      updatedAt: new Date().toISOString(),
      attachments: existingAttachments,
    }),
  });

  return true;
}

export function updateNewSessionDraftMeta(
  draftId: string,
  patch: { profileId?: ProfileId | null; model?: ModelSelection | null },
): void {
  const existing = currentSnapshot.newSessions.get(draftId);

  if (existing === undefined) {
    return;
  }

  const nextProfileId = patch.profileId !== undefined ? patch.profileId : existing.profileId;
  const nextModel = patch.model !== undefined ? patch.model : existing.model;

  if (nextProfileId === existing.profileId && sameModel(nextModel, existing.model)) {
    return;
  }

  commit({
    ...currentSnapshot,
    newSessions: withMapEntry(currentSnapshot.newSessions, draftId, {
      ...existing,
      profileId: nextProfileId,
      model: nextModel,
    }),
  });
}

export function deleteNewSessionDraft(draftId: string): void {
  const existing = currentSnapshot.newSessions.get(draftId);

  if (existing === undefined) {
    return;
  }

  releaseAttachmentPreviews(existing.attachments);
  commit({
    ...currentSnapshot,
    newSessions: withoutMapEntry(currentSnapshot.newSessions, draftId),
  });
}

export function clearDraftsForProfile(profileId: ProfileId, sessionIds: readonly string[]): void {
  let sessionsChanged = false;
  let newSessionsChanged = false;
  const nextSessions = new Map(currentSnapshot.sessions);
  const nextNewSessions = new Map(currentSnapshot.newSessions);

  for (const sessionId of sessionIds) {
    const existing = nextSessions.get(sessionId);

    if (existing !== undefined) {
      releaseAttachmentPreviews(existing.attachments);
      nextSessions.delete(sessionId);
      sessionsChanged = true;
    }
  }

  for (const [draftId, draft] of nextNewSessions) {
    if (draft.profileId === profileId) {
      releaseAttachmentPreviews(draft.attachments);
      nextNewSessions.delete(draftId);
      newSessionsChanged = true;
    }
  }

  if (sessionsChanged || newSessionsChanged) {
    commit({
      ...currentSnapshot,
      sessions: sessionsChanged ? nextSessions : currentSnapshot.sessions,
      newSessions: newSessionsChanged ? nextNewSessions : currentSnapshot.newSessions,
    });
  }
}

export function addSessionDraftAttachments(
  sessionId: string,
  added: readonly DraftAttachment[],
): void {
  if (added.length === 0) {
    return;
  }

  const existing = currentSnapshot.sessions.get(sessionId);

  commit(
    {
      ...currentSnapshot,
      sessions: withMapEntry(currentSnapshot.sessions, sessionId, {
        sessionId,
        text: existing?.text ?? "",
        updatedAt: new Date().toISOString(),
        attachments: [...(existing?.attachments ?? []), ...added],
      }),
    },
    false,
  );
}

export function addNewSessionDraftAttachments(
  draftId: string,
  added: readonly DraftAttachment[],
  meta: { profileId: ProfileId | null; model: ModelSelection | null },
): void {
  if (added.length === 0) {
    return;
  }

  const existing = currentSnapshot.newSessions.get(draftId);

  commit(
    {
      ...currentSnapshot,
      newSessions: withMapEntry(currentSnapshot.newSessions, draftId, {
        id: draftId,
        text: existing?.text ?? "",
        profileId: existing?.profileId ?? meta.profileId,
        model: existing?.model ?? meta.model,
        updatedAt: new Date().toISOString(),
        attachments: [...(existing?.attachments ?? []), ...added],
      }),
    },
    false,
  );
}

export function removeSessionDraftAttachments(sessionId: string, ids: readonly string[]): void {
  if (ids.length === 0) {
    return;
  }

  const next = removeAttachmentsFromMap(currentSnapshot.sessions, sessionId, ids);

  if (next !== undefined) {
    commit({ ...currentSnapshot, sessions: next }, false);
  }
}

export function removeNewSessionDraftAttachments(draftId: string, ids: readonly string[]): void {
  if (ids.length === 0) {
    return;
  }

  const next = removeAttachmentsFromMap(currentSnapshot.newSessions, draftId, ids);

  if (next !== undefined) {
    commit({ ...currentSnapshot, newSessions: next }, false);
  }
}

export function useDrafts(): DraftsSnapshot {
  return useSyncExternalStore(
    subscribe,
    () => currentSnapshot,
    () => EMPTY_SNAPSHOT,
  );
}
