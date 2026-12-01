import { useSyncExternalStore } from "react";
import type { RunId, SessionLeaf, TurnStreamEvent } from "@tetherbox/core/app";
import { createListenerSet } from "./listeners.ts";
import { applyTurnEventToState, type LiveTurnState, type UserTurnTrigger } from "./turn-state.ts";

const turns = new Map<string, LiveTurnState>();
const { subscribe, emit } = createListenerSet();

export function startTurn(
  sessionId: string,
  runId: RunId,
  options: { userTrigger?: UserTurnTrigger; baselineEntryCount: number; leaf: SessionLeaf | null },
): void {
  turns.set(sessionId, {
    runId,
    steps: [],
    waitingQuestionnaires: new Set(),
    baselineEntryCount: options.baselineEntryCount,
    leaf: options.leaf,
    ...(options.userTrigger !== undefined ? { userTrigger: options.userTrigger } : {}),
  });
  emit();
}

export function applyTurnEvent(sessionId: string, runId: RunId, event: TurnStreamEvent): void {
  const previous = turns.get(sessionId);
  const next = applyTurnEventToState(previous, runId, event);

  if (next !== undefined && next !== previous) {
    turns.set(sessionId, next);
    emit();
  }
}

export function clearTurn(sessionId: string, expectedRunId?: RunId): void {
  const current = turns.get(sessionId);

  if (current === undefined) {
    return;
  }

  if (expectedRunId !== undefined && current.runId !== expectedRunId) {
    return;
  }

  turns.delete(sessionId);
  emit();
}

export function clearAllTurns(): void {
  if (turns.size > 0) {
    turns.clear();
    emit();
  }
}

export function useLiveTurn(sessionId: string): LiveTurnState | undefined {
  return useSyncExternalStore(
    subscribe,
    () => turns.get(sessionId),
    () => undefined,
  );
}
