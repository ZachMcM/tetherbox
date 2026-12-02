import { useCallback, useSyncExternalStore } from "react";

const togglesBySession = new Map<string, Map<string, boolean>>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function setTraceOpen(sessionId: string, traceId: string, open: boolean): void {
  const toggles = togglesBySession.get(sessionId) ?? new Map<string, boolean>();

  toggles.set(traceId, open);
  togglesBySession.set(sessionId, toggles);

  for (const listener of listeners) {
    listener();
  }
}

/**
 * Expansion of one transcript trace. A trace follows `defaultOpen` until the user toggles it, and
 * the toggle outlives remounts, such as when a live turn is replaced by its persisted entries.
 */
export function useTraceOpen({
  sessionId,
  traceId,
  defaultOpen,
}: {
  sessionId: string;
  traceId: string;
  defaultOpen: boolean;
}): [boolean, (open: boolean) => void] {
  const toggled = useSyncExternalStore(subscribe, () =>
    togglesBySession.get(sessionId)?.get(traceId),
  );
  const setOpen = useCallback(
    (open: boolean) => setTraceOpen(sessionId, traceId, open),
    [sessionId, traceId],
  );

  return [toggled ?? defaultOpen, setOpen];
}
