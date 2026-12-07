import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  botIdSchema,
  runIdSchema,
  sessionIdSchema,
  type BotId,
  type RunRecord,
  type SessionId,
  type SessionRecord,
  type TurnTrigger,
} from "@tetherbox/core";
import { RunNotifications } from "./run-notifications.ts";

const BOT = botIdSchema.parse("assistant");
const CALLER = sessionIdSchema.parse("11111111-1111-4111-8111-111111111111");
const TARGET = sessionIdSchema.parse("22222222-2222-4222-8222-222222222222");
const RUN = runIdSchema.parse("33333333-3333-4333-8333-333333333333");

function session(id: SessionId, title: string): SessionRecord {
  const now = new Date().toISOString();

  return {
    id,
    botId: BOT,
    title,
    triggerKind: "agent",
    status: "idle",
    model: null,
    leaf: null,
    createdAt: now,
    updatedAt: now,
    lastReadAt: null,
    unreadAlert: false,
    errorMessage: null,
    error: null,
    archivedAt: null,
  };
}

function harness() {
  const enqueued: { botId: BotId; trigger: TurnTrigger; sessionId: SessionId | undefined }[] = [];
  const sessions = new Map([
    [CALLER, session(CALLER, "Inbox")],
    [TARGET, session(TARGET, "Auth refactor")],
  ]);
  const notifications = new RunNotifications({
    sessions: { get: (id) => sessions.get(id) },
    turns: () => ({
      enqueue(botId, trigger, options = {}) {
        enqueued.push({ botId, trigger, sessionId: options.sessionId });

        return {
          sessionId: options.sessionId ?? CALLER,
          run: { id: RUN, sessionId: CALLER, status: "queued", requestedAt: "" },
          done: Promise.resolve(),
        };
      },
    }),
  });

  return { enqueued, notifications };
}

const completed: RunRecord = {
  id: RUN,
  sessionId: TARGET,
  status: "completed",
  requestedAt: new Date().toISOString(),
  startedAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
  finalText: "Tests pass.",
};
const agentTrigger: TurnTrigger = {
  kind: "agent",
  fromBotId: BOT,
  fromSessionId: CALLER,
  text: "run the tests",
};

describe("RunNotifications", () => {
  it("wakes the caller once with the run's result", () => {
    const { enqueued, notifications } = harness();

    notifications.watch(RUN, { runId: RUN, botId: BOT, sessionId: CALLER });
    notifications.onTurnSettled({
      botId: BOT,
      sessionId: TARGET,
      trigger: agentTrigger,
      run: completed,
    });
    notifications.onTurnSettled({
      botId: BOT,
      sessionId: TARGET,
      trigger: agentTrigger,
      run: completed,
    });

    assert.deepEqual(enqueued, [
      {
        botId: BOT,
        sessionId: CALLER,
        trigger: {
          kind: "run_finished",
          botId: BOT,
          sessionId: TARGET,
          sessionTitle: "Auth refactor",
          runId: RUN,
          outcome: { status: "completed", finalText: "Tests pass." },
        },
      },
    ]);
  });

  it("ignores runs nobody watches", () => {
    const { enqueued, notifications } = harness();

    notifications.onTurnSettled({
      botId: BOT,
      sessionId: TARGET,
      trigger: agentTrigger,
      run: completed,
    });

    assert.deepEqual(enqueued, []);
  });
});
