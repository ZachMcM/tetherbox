import { randomUUID } from "node:crypto";
import {
  RpcError,
  sessionIdSchema,
  type SessionHandlers,
  type SessionId,
  type SessionLeaf,
  type SessionRecord,
  type SessionSearchMatch,
} from "@tetherbox/core";
import type { DaemonConfig } from "../../../config.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { DaemonEventBus } from "../../../events.ts";
import type { Poller } from "../../../jobs/poller.ts";
import type { BotRegistry } from "../../../bots/registry.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import {
  removeSessionAttachments,
  resolveSessionAttachments,
} from "../../../sessions/attachments.ts";
import { findMessageSnippet } from "../../../sessions/search.ts";
import {
  branchMessages,
  readSessionTranscript,
  removeSessionTranscript,
} from "../../../sessions/transcript.ts";
import type { McpElicitationStore } from "../../../sessions/elicitations.ts";
import { DEFAULT_SESSION_TITLE, type TurnRunner } from "../../../sessions/turns.ts";
import { requireBot } from "./require-bot.ts";
import { requireSession } from "./require-session.ts";

const SEARCH_MATCH_LIMIT = 20;

export function createSessionHandlers({
  config,
  sessions,
  events,
  registry,
  poller,
  reminders,
  elicitations,
  turns,
}: {
  config: DaemonConfig;
  sessions: SessionTable;
  events: DaemonEventBus;
  registry: BotRegistry;
  poller: Poller;
  reminders: ReminderStore;
  elicitations: McpElicitationStore;
  turns: TurnRunner;
}): SessionHandlers {
  const seenDedupeKeys = new Map<SessionId, Set<string>>();

  const moveLeaf = async (session: SessionRecord, leaf: SessionLeaf): Promise<SessionRecord> => {
    if (leaf.kind === "entry") {
      const entries = await readSessionTranscript(config.sessionsDir, session.botId, session.id);

      if (!entries.some((entry) => entry.type !== "session" && entry.id === leaf.entryId)) {
        throw new RpcError(400, `transcript entry "${leaf.entryId}" not found`);
      }
    }

    if (turns.isRunning(session.id)) {
      throw new RpcError(409, "Cannot move a session's branch while a turn is running.");
    }

    const updated = sessions.updateLeaf(session.id, leaf) ?? session;

    events.emit({ kind: "session_updated", session: updated });

    return updated;
  };

  return {
    list(botId) {
      return sessions.list(botId);
    },
    async search(query) {
      const matches: SessionSearchMatch[] = [];

      for (const session of sessions.list()) {
        if (session.archivedAt !== null) {
          continue;
        }

        const entries = await readSessionTranscript(config.sessionsDir, session.botId, session.id);
        const snippet = findMessageSnippet(branchMessages(entries, session.leaf), query);

        if (snippet !== undefined) {
          matches.push({ sessionId: session.id, snippet });
        }

        if (matches.length >= SEARCH_MATCH_LIMIT) {
          break;
        }
      }

      return matches;
    },
    create(botId, input) {
      requireBot(registry, botId);

      if (input.prompt !== undefined) {
        const { sessionId } = turns.enqueue(
          botId,
          { kind: "user", text: input.prompt, attachments: [] },
          { model: input.model },
        );
        const created =
          input.title !== undefined
            ? sessions.rename(sessionId, input.title)
            : sessions.get(sessionId);

        if (created === undefined) {
          throw new RpcError(404, `session "${sessionId}" not found`);
        }

        if (input.title !== undefined) {
          events.emit({ kind: "session_updated", session: created });
        }

        return created;
      }

      const sessionId = sessionIdSchema.parse(randomUUID());
      const created = sessions.create({
        id: sessionId,
        botId,
        title: input.title ?? DEFAULT_SESSION_TITLE,
        triggerKind: "user",
        model: input.model ?? null,
      });

      events.emit({ kind: "session_updated", session: created });

      return created;
    },
    async get(sessionId) {
      const session = requireSession(sessions, sessionId);
      const entries = await readSessionTranscript(config.sessionsDir, session.botId, sessionId);

      return { session, entries };
    },
    async sendMessage(sessionId, { text, attachmentIds, model, leaf, dedupeKey }) {
      const session = requireSession(sessions, sessionId);

      requireBot(registry, session.botId);

      let recordedKey: Set<string> | undefined;

      if (dedupeKey !== undefined) {
        let keys = seenDedupeKeys.get(sessionId);

        if (keys?.has(dedupeKey)) {
          return { accepted: true, sessionId };
        }

        if (keys === undefined) {
          keys = new Set();
          seenDedupeKeys.set(sessionId, keys);
        }

        keys.add(dedupeKey);
        recordedKey = keys;
      }

      try {
        const attachments = await resolveSessionAttachments(
          config.sessionsDir,
          session.botId,
          sessionId,
          attachmentIds,
        );

        if (leaf !== undefined) {
          await moveLeaf(session, leaf);
        }

        turns.enqueue(session.botId, { kind: "user", text, attachments }, { sessionId, model });

        return { accepted: true, sessionId };
      } catch (error) {
        if (dedupeKey !== undefined) {
          recordedKey?.delete(dedupeKey);
        }

        throw error;
      }
    },
    async rewind(sessionId, { leaf }) {
      const updated = await moveLeaf(requireSession(sessions, sessionId), leaf);

      seenDedupeKeys.delete(sessionId);

      return updated;
    },
    abort(sessionId) {
      requireSession(sessions, sessionId);

      return { aborted: turns.abort(sessionId) };
    },
    respondToElicitation(sessionId, elicitationId, response) {
      requireSession(sessions, sessionId);

      return elicitations.respond(sessionId, elicitationId, response);
    },
    update(sessionId, input) {
      let session = requireSession(sessions, sessionId);

      if (input.title !== undefined) {
        session = sessions.rename(sessionId, input.title) ?? session;
      }

      if (input.markRead === true) {
        session = sessions.markRead(sessionId) ?? session;
      }

      if (input.model !== undefined) {
        session = sessions.updateModel(sessionId, input.model) ?? session;
      }

      if (input.archived !== undefined) {
        session = sessions.setArchived(sessionId, input.archived) ?? session;
      }

      events.emit({ kind: "session_updated", session });

      return session;
    },
    async delete(sessionId) {
      const session = requireSession(sessions, sessionId);

      await turns.cancelSession(sessionId);
      seenDedupeKeys.delete(sessionId);
      poller.cancelBySession(sessionId);
      reminders.cancelBySession(sessionId);
      sessions.delete(sessionId);
      await removeSessionTranscript(config.sessionsDir, session.botId, sessionId);
      await removeSessionAttachments(config.sessionsDir, session.botId, sessionId);
      events.emit({ kind: "session_deleted", botId: session.botId, sessionId });
    },
  };
}
