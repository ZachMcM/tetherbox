import {
  integrationKey,
  RpcError,
  type AgentProfile,
  type OrchestrationHandlers,
  type ProfileDetail,
  type ProfileHandlers,
  type RunContext,
  type SessionId,
  type SessionRecord,
  type TurnTrigger,
} from "@tetherbox/core";
import type { DaemonConfig } from "../../../config.ts";
import type { ProfileTable } from "../../../db/profiles.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { readSessionTranscript, recentBranchMessages } from "../../../sessions/transcript.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { requireProfile } from "../../app/handlers/require-profile.ts";
import { requireSession } from "../../app/handlers/require-session.ts";

const MAX_LISTED_SESSIONS = 50;
const MAX_READ_ATTEMPTS = 3;

interface BranchState {
  session: SessionRecord;
  hasPendingTurns: boolean;
  rewoundTurnBaseline: number | undefined;
}

function sameBranchState(a: BranchState, b: BranchState): boolean {
  return (
    a.session.updatedAt === b.session.updatedAt &&
    JSON.stringify(a.session.leaf) === JSON.stringify(b.session.leaf) &&
    a.hasPendingTurns === b.hasPendingTurns &&
    a.rewoundTurnBaseline === b.rewoundTurnBaseline
  );
}

function toAgentProfile({
  id,
  name,
  description,
  buddy,
  model,
  enabledIntegrations,
}: ProfileDetail): AgentProfile {
  return { id, name, description, buddy, model, enabledIntegrations };
}

function agentTrigger(run: RunContext, text: string): TurnTrigger {
  return { kind: "agent", fromProfileId: run.profileId, fromSessionId: run.sessionId, text };
}

export function createOrchestrationHandlers({
  config,
  sessions,
  records,
  registry,
  integrations,
  turns,
  profiles,
}: {
  config: DaemonConfig;
  sessions: SessionTable;
  records: ProfileTable;
  registry: ProfileRegistry;
  integrations: IntegrationRegistry;
  turns: TurnRunner;
  profiles: ProfileHandlers;
}): OrchestrationHandlers {
  const branchState = (sessionId: SessionId): BranchState => ({
    session: requireSession(sessions, sessionId),
    hasPendingTurns: turns.hasPendingTurns(sessionId),
    rewoundTurnBaseline: turns.rewoundTurnBaseline(sessionId),
  });

  return {
    async listProfiles() {
      await integrations.reload();

      return registry.all().map(({ id }) => ({
        ...records.get(id),
        id,
        enabledIntegrations: integrations.enabledRefs(id).map(integrationKey),
      }));
    },
    async createProfile(input) {
      return toAgentProfile(await profiles.create(input));
    },
    async updateProfile(profileId, input) {
      return toAgentProfile(await profiles.update(profileId, input));
    },
    listSessions(profileId) {
      return sessions
        .list(profileId)
        .filter((session) => session.archivedAt === null)
        .slice(0, MAX_LISTED_SESSIONS);
    },
    async readSession(sessionId, messages) {
      for (let attempt = 1; ; attempt += 1) {
        const before = branchState(sessionId);
        const entries = await readSessionTranscript(
          config.sessionsDir,
          before.session.profileId,
          sessionId,
        );
        const after = branchState(sessionId);

        if (!sameBranchState(before, after)) {
          if (attempt < MAX_READ_ATTEMPTS) {
            continue;
          }

          throw new RpcError(
            409,
            `session "${sessionId}" kept changing while it was read. Try again.`,
          );
        }

        const { session, hasPendingTurns, rewoundTurnBaseline } = after;
        const leaf =
          rewoundTurnBaseline !== undefined && entries.length > rewoundTurnBaseline
            ? null
            : session.leaf;

        return {
          session,
          hasPendingTurns,
          messages: recentBranchMessages(entries, leaf, messages),
        };
      }
    },
    createSession(run, profileId, prompt) {
      requireProfile(registry, profileId);

      return requireSession(sessions, turns.enqueue(profileId, agentTrigger(run, prompt)));
    },
    sendMessage(run, sessionId, text) {
      if (sessionId === run.sessionId) {
        throw new RpcError(
          400,
          "A session can't message itself. Use schedule_reminder to follow up later.",
        );
      }

      const session = requireSession(sessions, sessionId);

      requireProfile(registry, session.profileId);
      turns.enqueue(session.profileId, agentTrigger(run, text), { sessionId });
    },
  };
}
