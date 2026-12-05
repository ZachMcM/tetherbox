import { useSyncExternalStore } from "react";
import type { PendingMcpElicitation } from "@tetherbox/core/app";
import { createListenerSet } from "./listeners.ts";

const EMPTY: readonly PendingMcpElicitation[] = [];
const bySession = new Map<string, readonly PendingMcpElicitation[]>();
const { subscribe, emit } = createListenerSet();

export function upsertPendingElicitation(elicitation: PendingMcpElicitation): void {
  const existing = bySession.get(elicitation.sessionId) ?? EMPTY;
  const index = existing.findIndex((item) => item.id === elicitation.id);
  const next =
    index === -1
      ? [...existing, elicitation]
      : existing.map((item) => (item.id === elicitation.id ? elicitation : item));

  bySession.set(elicitation.sessionId, next);
  emit();
}

export function removePendingElicitation(sessionId: string, elicitationId: string): void {
  const existing = bySession.get(sessionId);

  if (existing === undefined) {
    return;
  }

  const next = existing.filter((item) => item.id !== elicitationId);

  if (next.length === existing.length) {
    return;
  }

  if (next.length === 0) {
    bySession.delete(sessionId);
  } else {
    bySession.set(sessionId, next);
  }

  emit();
}

export function clearSessionElicitations(sessionId: string): void {
  if (bySession.delete(sessionId)) {
    emit();
  }
}

export function clearAllElicitations(): void {
  if (bySession.size > 0) {
    bySession.clear();
    emit();
  }
}

export function usePendingElicitations(sessionId: string): readonly PendingMcpElicitation[] {
  return useSyncExternalStore(
    subscribe,
    () => bySession.get(sessionId) ?? EMPTY,
    () => EMPTY,
  );
}
