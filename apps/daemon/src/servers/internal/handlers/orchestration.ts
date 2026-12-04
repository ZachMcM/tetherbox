import {
  integrationKey,
  RpcError,
  type OrchestrationBot,
  type OrchestrationHandlers,
  type BotHandlers,
  type BotId,
  type RunContext,
  type TurnTrigger,
} from "@tetherbox/core";
import type { DaemonConfig } from "../../../config.ts";
import type { BotTable } from "../../../db/bots.ts";
import type { RunTable } from "../../../db/runs.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { IntegrationRegistry } from "../../../bots/integrations.ts";
import type { BotRegistry } from "../../../bots/registry.ts";
import { readSessionTranscript, recentBranchMessages } from "../../../sessions/transcript.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { requireBot } from "../../app/handlers/require-bot.ts";
import { requireSession } from "../../app/handlers/require-session.ts";

const MAX_LISTED_SESSIONS = 50;
const RECENT_RUNS = 5;

function agentTrigger(run: RunContext, text: string): TurnTrigger {
  return { kind: "agent", fromBotId: run.botId, fromSessionId: run.sessionId, text };
}

export function createOrchestrationHandlers({
  config,
  sessions,
  runs,
  records,
  registry,
  integrations,
  turns,
  bots,
}: {
  config: DaemonConfig;
  sessions: SessionTable;
  runs: RunTable;
  records: BotTable;
  registry: BotRegistry;
  integrations: IntegrationRegistry;
  turns: TurnRunner;
  bots: BotHandlers;
}): OrchestrationHandlers {
  const orchestrationBot = (id: BotId): OrchestrationBot => ({
    ...records.get(id),
    id,
    enabledIntegrations: integrations.enabledRefs(id).map(integrationKey),
  });

  return {
    async listBots() {
      await integrations.reload();

      return registry.all().map(({ id }) => orchestrationBot(id));
    },
    async createBot(input) {
      await bots.create(input);

      return orchestrationBot(input.id);
    },
    async updateBot(botId, input) {
      await bots.update(botId, input);

      return orchestrationBot(botId);
    },
    listSessions(botId) {
      return sessions
        .list(botId)
        .filter((session) => session.archivedAt === null)
        .slice(0, MAX_LISTED_SESSIONS);
    },
    async readSession(sessionId, messages) {
      const session = requireSession(sessions, sessionId);
      const entries = await readSessionTranscript(config.sessionsDir, session.botId, sessionId);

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
    createSession(run, botId, prompt) {
      requireBot(registry, botId);

      const { sessionId, run: created } = turns.enqueue(botId, agentTrigger(run, prompt));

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

      requireBot(registry, session.botId);

      return turns.enqueue(session.botId, agentTrigger(run, text), { sessionId }).run;
    },
  };
}
