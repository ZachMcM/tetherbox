import type { SessionId, SessionRecord } from "@tetherbox/core";
import type { SessionTable } from "../db/sessions.ts";
import type { ProfileRegistry } from "../profiles/registry.ts";
import type { TurnRunner } from "../sessions/turns.ts";

export const MEMORY_UPKEEP_SCHEDULE = "0 4 * * *";

const MAX_SESSIONS_PER_UPKEEP = 20;

function sessionsForMemoryUpkeep(sessions: readonly SessionRecord[]): SessionId[] {
  const lastUpkeepAt = sessions
    .filter((session) => session.triggerKind === "memory" && session.status === "idle")
    .map((session) => session.createdAt)
    .reduce((latest, createdAt) => (createdAt > latest ? createdAt : latest), "");

  return sessions
    .filter((session) => session.triggerKind !== "memory" && session.updatedAt > lastUpkeepAt)
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_SESSIONS_PER_UPKEEP)
    .map((session) => session.id);
}

export async function runMemoryUpkeep({
  registry,
  sessions,
  turns,
}: {
  registry: ProfileRegistry;
  sessions: SessionTable;
  turns: TurnRunner;
}): Promise<void> {
  for (const profile of registry.all()) {
    try {
      const sessionIds = sessionsForMemoryUpkeep(sessions.list(profile.id));

      if (sessionIds.length > 0) {
        await turns.waitForSession(turns.enqueue(profile.id, { kind: "memory", sessionIds }));
      }
    } catch (error) {
      console.error(`memory upkeep for profile ${profile.id} failed`, error);
    }
  }
}
