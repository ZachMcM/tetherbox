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

const MAX_LISTED_SESSIONS = 50;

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
  const requireSession = (sessionId: SessionId): SessionRecord => {
    const session = sessions.get(sessionId);

    if (session === undefined) {
      throw new RpcError(404, `session "${sessionId}" not found`);
    }

    return session;
  };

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
      const session = requireSession(sessionId);
      const entries = await readSessionTranscript(config.sessionsDir, session.profileId, sessionId);
      const baseline = turns.liveBaselineEntryCount(sessionId);
      const leaf = baseline !== undefined && entries.length > baseline ? null : session.leaf;

      return {
        session,
        hasPendingTurns: turns.hasPendingTurns(sessionId),
        messages: recentBranchMessages(entries, leaf, messages),
      };
    },
    createSession(run, profileId, prompt) {
      requireProfile(registry, profileId);

      return requireSession(turns.enqueue(profileId, agentTrigger(run, prompt)));
    },
    sendMessage(run, sessionId, text) {
      if (sessionId === run.sessionId) {
        throw new RpcError(
          400,
          "A session can't message itself. Use schedule_reminder to follow up later.",
        );
      }

      const session = requireSession(sessionId);

      requireProfile(registry, session.profileId);
      turns.enqueue(session.profileId, agentTrigger(run, text), { sessionId });
    },
  };
}
