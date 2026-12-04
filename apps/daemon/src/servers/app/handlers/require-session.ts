import { RpcError, type SessionId, type SessionRecord } from "@tetherbox/core";
import type { SessionTable } from "../../../db/sessions.ts";

export function requireSession(sessions: SessionTable, id: SessionId): SessionRecord {
  const session = sessions.get(id);

  if (session === undefined) {
    throw new RpcError(404, `session "${id}" not found`);
  }

  return session;
}
