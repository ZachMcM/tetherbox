import { randomUUID } from "node:crypto";
import {
  RpcError,
  sessionIdSchema,
  type SessionHandlers,
  type SessionId,
  type SessionLeaf,
  type SessionRecord,
} from "@tetherbox/core";
import type { DaemonConfig } from "../../../config.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { DaemonEventBus } from "../../../events.ts";
import type { Poller } from "../../../jobs/poller.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import {
  removeSessionAttachments,
  resolveSessionAttachments,
} from "../../../sessions/attachments.ts";
import { readSessionTranscript, removeSessionTranscript } from "../../../sessions/transcript.ts";
import {
  DEFAULT_SESSION_TITLE,
  sessionTitleFromUserMessage,
  type TurnRunner,
} from "../../../sessions/turns.ts";
import { requireProfile } from "./require-profile.ts";

export function createSessionHandlers({
  config,
  sessions,
  events,
  registry,
  poller,
  reminders,
  turns,
}: {
  config: DaemonConfig;
  sessions: SessionTable;
  events: DaemonEventBus;
  registry: ProfileRegistry;
  poller: Poller;
  reminders: ReminderStore;
  turns: TurnRunner;
}): SessionHandlers {
  const seenDedupeKeys = new Map<SessionId, Set<string>>();

  const requireSession = (sessionId: SessionId): SessionRecord => {
    const session = sessions.get(sessionId);

    if (session === undefined) {
      throw new RpcError(404, `session "${sessionId}" not found`);
    }

    return session;
  };

  const moveLeaf = async (session: SessionRecord, leaf: SessionLeaf): Promise<SessionRecord> => {
    if (leaf.kind === "entry") {
      const entries = await readSessionTranscript(
        config.sessionsDir,
        session.profileId,
        session.id,
      );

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
    list(profileId) {
      return sessions.list(profileId);
    },
    create(profileId, input) {
      requireProfile(registry, profileId);

      if (input.prompt !== undefined) {
        const sessionId = turns.enqueue(
          profileId,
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
        profileId,
        title: input.title ?? DEFAULT_SESSION_TITLE,
        triggerKind: "user",
        model: input.model ?? null,
      });

      events.emit({ kind: "session_updated", session: created });

      return created;
    },
    async get(sessionId) {
      const session = requireSession(sessionId);
      const entries = await readSessionTranscript(config.sessionsDir, session.profileId, sessionId);

      return { session, entries };
    },
    async sendMessage(sessionId, { text, attachmentIds, model, leaf, dedupeKey }) {
      const session = requireSession(sessionId);

      requireProfile(registry, session.profileId);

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
          session.profileId,
          sessionId,
          attachmentIds,
        );

        if (leaf !== undefined) {
          await moveLeaf(session, leaf);
        }

        if (session.title === DEFAULT_SESSION_TITLE) {
          const renamed = sessions.rename(
            sessionId,
            sessionTitleFromUserMessage(text, attachments),
          );

          if (renamed !== undefined) {
            events.emit({ kind: "session_updated", session: renamed });
          }
        }

        turns.enqueue(session.profileId, { kind: "user", text, attachments }, { sessionId, model });

        return { accepted: true, sessionId };
      } catch (error) {
        if (dedupeKey !== undefined) {
          recordedKey?.delete(dedupeKey);
        }

        throw error;
      }
    },
    async rewind(sessionId, { leaf }) {
      const updated = await moveLeaf(requireSession(sessionId), leaf);

      seenDedupeKeys.delete(sessionId);

      return updated;
    },
    abort(sessionId) {
      requireSession(sessionId);

      return { aborted: turns.abort(sessionId) };
    },
    update(sessionId, input) {
      let session = requireSession(sessionId);

      if (input.title !== undefined) {
        session = sessions.rename(sessionId, input.title) ?? session;
      }

      if (input.markRead === true) {
        session = sessions.markRead(sessionId) ?? session;
      }

      if (input.archived !== undefined) {
        session = sessions.setArchived(sessionId, input.archived) ?? session;
      }

      events.emit({ kind: "session_updated", session });

      return session;
    },
    async delete(sessionId) {
      const session = requireSession(sessionId);

      await turns.cancelSession(sessionId);
      seenDedupeKeys.delete(sessionId);
      poller.cancelBySession(sessionId);
      reminders.cancelBySession(sessionId);
      sessions.delete(sessionId);
      await removeSessionTranscript(config.sessionsDir, session.profileId, sessionId);
      await removeSessionAttachments(config.sessionsDir, session.profileId, sessionId);
      events.emit({ kind: "session_deleted", profileId: session.profileId, sessionId });
    },
  };
}
