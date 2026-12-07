import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { botIdSchema, updateSessionInputSchema, type DaemonEvent } from "@tetherbox/core";
import { IntegrationRegistry } from "../../../bots/integrations.ts";
import { BotRegistry } from "../../../bots/registry.ts";
import { AgentProcessRunner } from "../../../clis/agent-process.ts";
import { loadConfig } from "../../../config.ts";
import { createLlmOAuth } from "../../../credentials/llm-oauth.ts";
import { openDaemonDb } from "../../../db/database.ts";
import { DaemonEventBus } from "../../../events.ts";
import { Poller } from "../../../jobs/poller.ts";
import { ReminderStore } from "../../../jobs/reminders.ts";
import { Scheduler } from "../../../jobs/scheduler.ts";
import { McpElicitationStore } from "../../../sessions/elicitations.ts";
import { TurnRunner } from "../../../sessions/turns.ts";
import { Telemetry } from "../../../telemetry.ts";
import { RunNotifications } from "../../../sessions/run-notifications.ts";
import { createOrchestrationHandlers } from "../../internal/handlers/orchestration.ts";
import { createBotHandlers } from "./bots.ts";
import { createSessionHandlers } from "./sessions.ts";

async function createBotHandlerHarness() {
  const root = await mkdtemp(join(tmpdir(), "tetherbox-bots-handler-"));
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
  const sessions = createSessionHandlers({
    config,
    sessions: db.sessions,
    events,
    registry,
    poller,
    reminders,
    elicitations,
    turns,
  });
  const orchestration = createOrchestrationHandlers({
    config,
    sessions: db.sessions,
    runs: db.runs,
    records: db.bots,
    registry,
    integrations,
    turns,
    notifications: new RunNotifications({ sessions: db.sessions, turns: () => turns }),
    bots,
  });

  await registry.loadAll();
  await integrations.reload();

  return {
    db,
    events,
    bots,
    orchestration,
    sessions,
    cleanup: async () => {
      scheduler.stopAll();
      poller.stopAll();
      reminders.stopAll();
      db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test("bots.create creates a bot without creating a session", async () => {
  const harness = await createBotHandlerHarness();
  const receivedEvents: DaemonEvent[] = [];
  const unsubscribe = harness.events.subscribe((event) => {
    receivedEvents.push(event);
  });

  try {
    const workId = botIdSchema.parse("work");
    const created = await harness.bots.create({
      id: workId,
      name: "Work",
      description: "Engineering work",
    });

    assert.equal(created.id, workId);
    assert.equal(created.name, "Work");
    assert.equal(harness.db.sessions.list().length, 0);
    assert.equal(harness.db.sessions.list(workId).length, 0);
    assert.deepEqual(receivedEvents, []);
  } finally {
    unsubscribe();
    await harness.cleanup();
  }
});

test("orchestration.createBot creates a bot without creating a session", async () => {
  const harness = await createBotHandlerHarness();

  try {
    const researchId = botIdSchema.parse("research");
    const created = await harness.orchestration.createBot({
      id: researchId,
      name: "Research",
      description: "Deep dives",
    });

    assert.equal(created.id, researchId);
    assert.equal(harness.db.sessions.list().length, 0);
  } finally {
    await harness.cleanup();
  }
});

test("changing a session model and effort persists them and emits the updated session", async () => {
  const harness = await createBotHandlerHarness();
  const receivedEvents: DaemonEvent[] = [];
  const unsubscribe = harness.events.subscribe((event) => receivedEvents.push(event));

  try {
    const bot = await harness.bots.create({ id: botIdSchema.parse("work"), name: "Work" });
    const session = harness.sessions.create(bot.id, {
      title: "Existing conversation",
      model: { provider: "anthropic", auth: "api-key", id: "claude-sonnet-4-6", effort: "low" },
    });
    const model = { provider: "openai", auth: "api-key", id: "gpt-5.2", effort: "high" };
    const updated = harness.sessions.update(session.id, updateSessionInputSchema.parse({ model }));

    assert.deepEqual(updated, { ...session, model });
    assert.deepEqual((await harness.sessions.get(session.id)).session, updated);
    assert.deepEqual(receivedEvents.at(-1), { kind: "session_updated", session: updated });

    const effortOnly = { ...model, effort: "medium" };

    harness.sessions.update(session.id, updateSessionInputSchema.parse({ model: effortOnly }));
    harness.sessions.update(session.id, { markRead: true });
    assert.deepEqual(harness.db.sessions.get(session.id)?.model, effortOnly);

    harness.sessions.update(session.id, updateSessionInputSchema.parse({ model: null }));
    assert.equal(harness.db.sessions.get(session.id)?.model, null);
  } finally {
    unsubscribe();
    await harness.cleanup();
  }
});
