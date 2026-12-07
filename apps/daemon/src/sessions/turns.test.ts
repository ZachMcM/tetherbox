import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  botIdSchema,
  sessionIdSchema,
  type RunId,
  type TurnInput,
  type TurnTrigger,
} from "@tetherbox/core";
import { IntegrationRegistry } from "../bots/integrations.ts";
import { BotRegistry } from "../bots/registry.ts";
import { AgentProcessRunner } from "../clis/agent-process.ts";
import { loadConfig } from "../config.ts";
import { createLlmOAuth } from "../credentials/llm-oauth.ts";
import { openDaemonDb } from "../db/database.ts";
import { DaemonEventBus } from "../events.ts";
import { Poller } from "../jobs/poller.ts";
import { ReminderStore } from "../jobs/reminders.ts";
import { Scheduler } from "../jobs/scheduler.ts";
import { createBotHandlers } from "../servers/app/handlers/bots.ts";
import { Telemetry } from "../telemetry.ts";
import type { RunAgentOptions } from "./agent-spawner.ts";
import { McpElicitationStore } from "./elicitations.ts";
import { TurnRunner } from "./turns.ts";

interface DeferredTurn {
  input: TurnInput;
  signal: AbortSignal | undefined;
  resolve: () => void;
  reject: (error: Error) => void;
}

async function createTurnHarness(maxConcurrentTurns: number) {
  const root = await mkdtemp(join(tmpdir(), "tetherbox-turns-"));
  const dataDir = join(root, "data");
  const botsDir = join(root, "bots");
  const integrationsDir = join(root, "integrations");
  const sessionsDir = join(root, "sessions");

  await mkdir(dataDir, { recursive: true });
  await mkdir(botsDir, { recursive: true });
  await mkdir(integrationsDir, { recursive: true });
  await mkdir(sessionsDir, { recursive: true });

  const config = loadConfig({
    TETHERBOX_DATA_DIR: dataDir,
    TETHERBOX_BOTS_DIR: botsDir,
    TETHERBOX_INTEGRATIONS_DIR: integrationsDir,
    TETHERBOX_SESSIONS_DIR: sessionsDir,
    TETHERBOX_SOCKET: join(root, "internal.sock"),
    TETHERBOX_TELEMETRY: "false",
  });

  const db = openDaemonDb(dataDir);

  db.settings.update({
    defaultModel: {
      provider: "anthropic",
      auth: "api-key",
      id: "claude-sonnet-4-6",
    },
    maxConcurrentTurns,
  });

  const events = new DaemonEventBus();
  const elicitations = new McpElicitationStore({ events });
  const registry = new BotRegistry(botsDir);
  const runner = new AgentProcessRunner(undefined);
  const integrations = await IntegrationRegistry.open({
    dir: integrationsDir,
    runner,
    table: db.botIntegrations,
  });
  const scheduler = new Scheduler(
    () => undefined,
    () => "UTC",
  );
  const poller = new Poller({
    table: db.pollJobs,
    runner,
    botDir: (botId) => registry.get(botId)?.dir,
    onFire: () => undefined,
  });
  const reminders = new ReminderStore(db.reminders, () => undefined);
  const llmOAuth = createLlmOAuth(dataDir);
  const telemetry = new Telemetry({
    config: config.telemetry,
    settings: db.settings,
    registry,
    integrations,
    pollJobs: db.pollJobs,
    reminders: db.reminders,
  });

  const active = new Map<RunId, DeferredTurn>();
  const settled: { runId: RunId; status: string }[] = [];
  const startedOrder: RunId[] = [];
  let inFlight = 0;
  let peakInFlight = 0;
  const startWaiters: (() => void)[] = [];

  const notifyStartWaiters = () => {
    while (startWaiters.length > 0) {
      startWaiters.shift()?.();
    }
  };

  const waitForActiveCount = async (expected: number): Promise<void> => {
    while (active.size < expected) {
      await new Promise<void>((resolve) => {
        startWaiters.push(resolve);
      });
    }
  };

  const waitForStarted = async (runId: RunId): Promise<DeferredTurn> => {
    while (!active.has(runId)) {
      await new Promise<void>((resolve) => {
        startWaiters.push(resolve);
      });
    }

    const found = active.get(runId);

    assert.ok(found !== undefined);

    return found;
  };

  const turns = new TurnRunner({
    config,
    registry,
    llmOAuth,
    sessions: db.sessions,
    runs: db.runs,
    bots: db.bots,
    settings: db.settings,
    events,
    elicitations,
    integrations,
    telemetry,
    onIntegrationsReloaded: async () => undefined,
    onBotReloaded: async () => [],
    onTurnSettled: ({ run }) => {
      settled.push({ runId: run.id, status: run.status });
    },
    runAgent: (_agent, input, options?: RunAgentOptions) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      startedOrder.push(input.runId);

      return new Promise<void>((resolve, reject) => {
        const settle = (fn: () => void) => {
          if (!active.has(input.runId)) {
            return;
          }

          active.delete(input.runId);
          inFlight -= 1;
          fn();
        };

        const deferred: DeferredTurn = {
          input,
          signal: options?.signal,
          resolve: () => {
            settle(() => {
              options?.onEvent?.({ kind: "turn_end", finalText: "ok" });
              resolve();
            });
          },
          reject: (error) => {
            settle(() => reject(error));
          },
        };

        if (options?.signal?.aborted) {
          inFlight -= 1;
          reject(new Error("aborted"));

          return;
        }

        options?.signal?.addEventListener(
          "abort",
          () => {
            deferred.reject(new Error("aborted"));
          },
          { once: true },
        );

        active.set(input.runId, deferred);
        notifyStartWaiters();
      });
    },
  });

  const bots = createBotHandlers({
    integrations,
    config,
    runner,
    sessions: db.sessions,
    records: db.bots,
    events,
    registry,
    scheduler,
    poller,
    reminders,
    turns,
  });

  await registry.loadAll();
  await integrations.reload();

  const botA = await bots.create({ id: botIdSchema.parse("bot-a"), name: "Bot A" });
  const botB = await bots.create({ id: botIdSchema.parse("bot-b"), name: "Bot B" });

  return {
    db,
    turns,
    botA: botA.id,
    botB: botB.id,
    active,
    settled,
    startedOrder,
    getPeakInFlight: () => peakInFlight,
    waitForActiveCount,
    waitForStarted,
    cleanup: async () => {
      await turns.shutdown();
      scheduler.stopAll();
      poller.stopAll();
      reminders.stopAll();
      db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function webhookTrigger(name: string): TurnTrigger {
  return { kind: "webhook", hook: name, prompt: `hook ${name}`, payload: {} };
}

function cronTrigger(name: string): TurnTrigger {
  return { kind: "cron", job: name, prompt: `cron ${name}` };
}

function userTrigger(text: string): TurnTrigger {
  return { kind: "user", text, attachments: [] };
}

async function flushMicrotasks(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 25));
}

describe("maxConcurrentTurns setting", () => {
  it("defaults to 3", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "tetherbox-settings-"));
    const db = openDaemonDb(dataDir);

    try {
      assert.equal(db.settings.get().maxConcurrentTurns, 3);
    } finally {
      db.close();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});

describe("TurnRunner concurrency and scheduling", () => {
  it("enforces the global concurrency cap across sessions and bots while keeping waiting runs queued", async () => {
    const harness = await createTurnHarness(2);

    try {
      const r1 = harness.turns.enqueue(harness.botA, webhookTrigger("w1"));
      const r2 = harness.turns.enqueue(harness.botB, webhookTrigger("w2"));
      const r3 = harness.turns.enqueue(harness.botA, webhookTrigger("w3"));
      const r4 = harness.turns.enqueue(harness.botB, webhookTrigger("w4"));
      const r5 = harness.turns.enqueue(harness.botA, webhookTrigger("w5"));

      await harness.waitForActiveCount(2);
      await flushMicrotasks();

      assert.equal(harness.active.size, 2);
      assert.equal(harness.getPeakInFlight(), 2);
      assert.equal(harness.db.runs.get(r1.run.id)?.status, "running");
      assert.equal(harness.db.runs.get(r2.run.id)?.status, "running");
      assert.equal(harness.db.runs.get(r3.run.id)?.status, "queued");
      assert.equal(harness.db.runs.get(r4.run.id)?.status, "queued");
      assert.equal(harness.db.runs.get(r5.run.id)?.status, "queued");

      harness.active.get(r1.run.id)?.resolve();
      await r1.done;
      await harness.waitForStarted(r3.run.id);
      assert.equal(harness.active.size, 2);
      assert.equal(harness.db.runs.get(r4.run.id)?.status, "queued");

      harness.active.get(r2.run.id)?.resolve();
      await r2.done;
      await harness.waitForStarted(r4.run.id);
      assert.equal(harness.active.size, 2);
      assert.equal(harness.db.runs.get(r5.run.id)?.status, "queued");

      harness.active.get(r3.run.id)?.resolve();
      await r3.done;
      await harness.waitForStarted(r5.run.id);

      harness.active.get(r4.run.id)?.resolve();
      harness.active.get(r5.run.id)?.resolve();
      await Promise.all([r4.done, r5.done]);

      assert.equal(harness.getPeakInFlight(), 2);
      assert.deepEqual(harness.startedOrder, [
        r1.run.id,
        r2.run.id,
        r3.run.id,
        r4.run.id,
        r5.run.id,
      ]);
    } finally {
      await harness.cleanup();
    }
  });

  it("starts queued turns when the concurrency limit is raised", async () => {
    const harness = await createTurnHarness(1);

    try {
      const r1 = harness.turns.enqueue(harness.botA, webhookTrigger("w1"));
      const r2 = harness.turns.enqueue(harness.botB, webhookTrigger("w2"));

      await harness.waitForActiveCount(1);
      await flushMicrotasks();
      assert.equal(harness.db.runs.get(r2.run.id)?.status, "queued");

      harness.db.settings.update({ maxConcurrentTurns: 2 });
      harness.turns.drainQueue();
      await harness.waitForStarted(r2.run.id);
      assert.equal(harness.active.size, 2);

      harness.active.get(r1.run.id)?.resolve();
      harness.active.get(r2.run.id)?.resolve();
      await Promise.all([r1.done, r2.done]);
    } finally {
      await harness.cleanup();
    }
  });

  it("starts interactive turns ahead of queued background turns while keeping FIFO within each priority", async () => {
    const h = await createTurnHarness(1);

    try {
      const pollTarget = h.db.sessions.create({
        id: sessionIdSchema.parse("00000000-0000-4000-8000-000000000001"),
        botId: h.botA,
        title: "Poll session",
        triggerKind: "user",
        model: null,
      });
      const reminderTarget = h.db.sessions.create({
        id: sessionIdSchema.parse("00000000-0000-4000-8000-000000000002"),
        botId: h.botA,
        title: "Reminder session",
        triggerKind: "user",
        model: null,
      });

      const initial = h.turns.enqueue(h.botA, webhookTrigger("initial"));

      await h.waitForStarted(initial.run.id);

      const bgCron = h.turns.enqueue(h.botA, cronTrigger("c1"));
      const bgWebhook = h.turns.enqueue(h.botA, webhookTrigger("w1"));
      const intUser = h.turns.enqueue(h.botA, userTrigger("hello"));
      const bgPoll = h.turns.enqueue(
        h.botA,
        { kind: "poll", job: "p1", prompt: "poll", status: "done", output: "done" },
        { sessionId: pollTarget.id },
      );
      const intAgent = h.turns.enqueue(h.botB, {
        kind: "agent",
        fromBotId: h.botA,
        fromSessionId: initial.sessionId,
        text: "delegate",
      });
      const bgReminder = h.turns.enqueue(
        h.botA,
        { kind: "reminder", name: "r1", prompt: "remind" },
        { sessionId: reminderTarget.id },
      );

      const all = [initial, bgCron, bgWebhook, intUser, bgPoll, intAgent, bgReminder];

      h.active.get(initial.run.id)?.resolve();

      const expectedAfterInitial = [
        intUser.run.id,
        intAgent.run.id,
        bgCron.run.id,
        bgWebhook.run.id,
        bgPoll.run.id,
        bgReminder.run.id,
      ];

      for (const expectedRunId of expectedAfterInitial) {
        const started = await h.waitForStarted(expectedRunId);

        started.resolve();
      }

      await Promise.all(all.map((entry) => entry.done));

      assert.deepEqual(h.startedOrder, [initial.run.id, ...expectedAfterInitial]);
    } finally {
      await h.cleanup();
    }
  });

  it("preserves per-session order even when a later turn in the same session has higher priority", async () => {
    const harness = await createTurnHarness(2);

    try {
      const first = harness.turns.enqueue(harness.botA, webhookTrigger("first"));
      const second = harness.turns.enqueue(harness.botA, userTrigger("second"), {
        sessionId: first.sessionId,
      });

      await harness.waitForStarted(first.run.id);
      await flushMicrotasks();

      assert.equal(harness.active.size, 1);
      assert.equal(harness.db.runs.get(second.run.id)?.status, "queued");

      harness.active.get(first.run.id)?.resolve();
      await first.done;

      const startedSecond = await harness.waitForStarted(second.run.id);

      startedSecond.resolve();
      await second.done;

      assert.deepEqual(harness.startedOrder, [first.run.id, second.run.id]);
    } finally {
      await harness.cleanup();
    }
  });

  it("aborting a waiting turn marks it aborted without freeing a slot it never held", async () => {
    const harness = await createTurnHarness(1);

    try {
      const running = harness.turns.enqueue(harness.botA, webhookTrigger("running"));

      await harness.waitForStarted(running.run.id);

      const waitingToAbort = harness.turns.enqueue(harness.botA, webhookTrigger("abort-me"));
      const waitingAfter = harness.turns.enqueue(harness.botA, webhookTrigger("after"));

      assert.equal(harness.db.runs.get(waitingToAbort.run.id)?.status, "queued");
      assert.equal(harness.turns.abort(waitingToAbort.sessionId), true);
      assert.equal(harness.turns.abort(waitingToAbort.sessionId), false);

      await waitingToAbort.done;
      await flushMicrotasks();

      assert.equal(harness.db.runs.get(waitingToAbort.run.id)?.status, "aborted");
      assert.deepEqual(harness.settled, [{ runId: waitingToAbort.run.id, status: "aborted" }]);
      assert.equal(harness.active.size, 1);
      assert.ok(harness.active.has(running.run.id));
      assert.equal(harness.db.runs.get(waitingAfter.run.id)?.status, "queued");

      harness.active.get(running.run.id)?.resolve();
      await running.done;

      const startedAfter = await harness.waitForStarted(waitingAfter.run.id);

      startedAfter.resolve();
      await waitingAfter.done;

      assert.equal(harness.getPeakInFlight(), 1);
      assert.deepEqual(harness.startedOrder, [running.run.id, waitingAfter.run.id]);
    } finally {
      await harness.cleanup();
    }
  });

  it("handles cancelSession, cancelBot, shutdown, and agent crashes without leaking slots", async () => {
    const harness = await createTurnHarness(1);

    try {
      const first = harness.turns.enqueue(harness.botA, webhookTrigger("first"));

      await harness.waitForStarted(first.run.id);

      const cancelledSessionTurn = harness.turns.enqueue(harness.botA, webhookTrigger("del-sess"));
      const cancelledBotTurn = harness.turns.enqueue(harness.botB, webhookTrigger("del-bot"));
      const crashingTurn = harness.turns.enqueue(harness.botA, webhookTrigger("crash"));
      const survivorTurn = harness.turns.enqueue(harness.botA, webhookTrigger("survivor"));

      await harness.turns.cancelSession(cancelledSessionTurn.sessionId);
      await cancelledSessionTurn.done;
      assert.equal(harness.db.runs.get(cancelledSessionTurn.run.id)?.status, "aborted");

      await harness.turns.cancelBot(harness.botB, [cancelledBotTurn.sessionId]);
      await cancelledBotTurn.done;
      assert.equal(harness.db.runs.get(cancelledBotTurn.run.id)?.status, "aborted");
      harness.turns.finishBotDeletion(harness.botB);

      assert.equal(harness.active.size, 1);

      harness.active.get(first.run.id)?.resolve();
      await first.done;

      const crashHandle = await harness.waitForStarted(crashingTurn.run.id);

      crashHandle.reject(new Error("boom"));
      await crashingTurn.done;
      assert.equal(harness.db.runs.get(crashingTurn.run.id)?.status, "failed");

      const survivorHandle = await harness.waitForStarted(survivorTurn.run.id);
      const shutdownWaiting = harness.turns.enqueue(harness.botA, webhookTrigger("shutdown-wait"));

      assert.equal(harness.db.runs.get(shutdownWaiting.run.id)?.status, "queued");

      const shutdownPromise = harness.turns.shutdown();

      await shutdownPromise;
      await Promise.all([survivorTurn.done, shutdownWaiting.done]);

      assert.equal(survivorHandle.signal?.aborted, true);
      assert.equal(harness.db.runs.get(shutdownWaiting.run.id)?.status, "aborted");
      assert.equal(harness.getPeakInFlight(), 1);
      assert.deepEqual(harness.startedOrder, [
        first.run.id,
        crashingTurn.run.id,
        survivorTurn.run.id,
      ]);
    } finally {
      await harness.cleanup();
    }
  });
});
