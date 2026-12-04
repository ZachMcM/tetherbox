import {
  integrationKey,
  RpcError,
  type AgentProfile,
  type OrchestrationHandlers,
  type ProfileHandlers,
  type ProfileId,
  type RunContext,
  type TurnTrigger,
} from "@tetherbox/core";
import type { DaemonConfig } from "../../../config.ts";
import type { ProfileTable } from "../../../db/profiles.ts";
import type { RunTable } from "../../../db/runs.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { readSessionTranscript, recentBranchMessages } from "../../../sessions/transcript.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { requireProfile } from "../../app/handlers/require-profile.ts";
import { requireSession } from "../../app/handlers/require-session.ts";

const MAX_LISTED_SESSIONS = 50;
const RECENT_RUNS = 5;

function agentTrigger(run: RunContext, text: string): TurnTrigger {
  return { kind: "agent", fromProfileId: run.profileId, fromSessionId: run.sessionId, text };
}

export function createOrchestrationHandlers({
  config,
  sessions,
  runs,
  records,
  registry,
  integrations,
  turns,
  profiles,
}: {
  config: DaemonConfig;
  sessions: SessionTable;
  runs: RunTable;
  records: ProfileTable;
  registry: ProfileRegistry;
  integrations: IntegrationRegistry;
  turns: TurnRunner;
  profiles: ProfileHandlers;
}): OrchestrationHandlers {
  const agentProfile = (id: ProfileId): AgentProfile => ({
    ...records.get(id),
    id,
    enabledIntegrations: integrations.enabledRefs(id).map(integrationKey),
  });

  return {
    async listProfiles() {
      await integrations.reload();

      return registry.all().map(({ id }) => agentProfile(id));
    },
    async createProfile(input) {
      await profiles.create(input);

      return agentProfile(input.id);
    },
    async updateProfile(profileId, input) {
      await profiles.update(profileId, input);

      return agentProfile(profileId);
    },
    listSessions(profileId) {
      return sessions
        .list(profileId)
        .filter((session) => session.archivedAt === null)
        .slice(0, MAX_LISTED_SESSIONS);
    },
    async readSession(sessionId, messages) {
      const session = requireSession(sessions, sessionId);
      const entries = await readSessionTranscript(config.sessionsDir, session.profileId, sessionId);

      return {
        session,
        recentRuns: runs.listRecent(sessionId, RECENT_RUNS),
        messages: recentBranchMessages(entries, session.leaf, messages),
      };
    },
    readRun(runId) {
      const run = runs.get(runId);

      if (run === undefined) {
        throw new RpcError(404, `run "${runId}" not found`);
      }

      return run;
    },
    createSession(run, profileId, prompt) {
      requireProfile(registry, profileId);

      const { sessionId, run: created } = turns.enqueue(profileId, agentTrigger(run, prompt));

      return { session: requireSession(sessions, sessionId), run: created };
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

      return turns.enqueue(session.profileId, agentTrigger(run, text), { sessionId }).run;
    },
  };
}
