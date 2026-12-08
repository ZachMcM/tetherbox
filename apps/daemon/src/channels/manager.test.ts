import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  botIdSchema,
  entryNameSchema,
  runIdSchema,
  sessionIdSchema,
  type BotId,
  type ChannelDetail,
  type ChannelStatus,
  type RunRecord,
  type SessionId,
  type TurnTrigger,
} from "@tetherbox/core";
import { openDaemonDb, type DaemonDb } from "../db/database.ts";
import { DaemonEventBus } from "../events.ts";
import { McpElicitationStore } from "../sessions/elicitations.ts";
import type { ChannelConnector, ConnectorContext, InboundMessage } from "./connector.ts";
import { ChannelManager, splitReply } from "./manager.ts";

const BOT_ID = botIdSchema.parse("assistant");
const OWNER = { id: "1001", name: "Sam" };
const STRANGER = { id: "2002", name: "Mallory" };
const SECRET = "valid-secret";

class FakeConnector implements ChannelConnector {
  readonly account = "@tether_test_bot";
  readonly maxMessageChars = 4096;
  readonly sent: { peerId: string; text: string }[] = [];
  typing = 0;
  unregistered = 0;
  context: ConnectorContext | undefined;

  async sync(context: ConnectorContext): Promise<ChannelStatus> {
    this.context = context;

    return { kind: "connected", transport: "polling" };
  }

  async stop(): Promise<void> {}

  async unregister(): Promise<void> {
    this.unregistered += 1;
  }

  handleWebhook(headers: Headers) {
    return headers.get("x-secret") === SECRET
      ? { kind: "accepted" as const, messages: [] }
      : { kind: "rejected" as const };
  }

  async send(peerId: string, text: string): Promise<void> {
    this.sent.push({ peerId, text });
  }

  startTyping(): () => void {
    this.typing += 1;

    return () => {
      this.typing -= 1;
    };
  }

  receive(message: Omit<InboundMessage, "messageId" | "media">): void {
    this.context?.onMessage({ messageId: randomUUID(), media: [], ...message });
  }
}

interface Enqueued {
  botId: BotId;
  sessionId: SessionId;
  trigger: TurnTrigger;
  run: RunRecord;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("ChannelManager", () => {
  let dir: string;
  let db: DaemonDb;
  let connector: FakeConnector;
  let enqueued: Enqueued[];
  let manager: ChannelManager;
  let channel: ChannelDetail;
  let elicitations: McpElicitationStore;

  const requestElicitation = (
    index: number,
    input: Pick<Parameters<McpElicitationStore["request"]>[1], "message" | "requestedSchema">,
  ) => {
    const call = enqueued[index];

    assert.ok(call !== undefined);

    return elicitations.request(
      { botId: call.botId, sessionId: call.sessionId, runId: call.run.id },
      { serverName: entryNameSchema.parse("gmail"), ...input },
    );
  };

  const settle = (index: number, finalText: string | null) => {
    const call = enqueued[index];

    assert.ok(call !== undefined);
    manager.onTurnSettled({
      botId: call.botId,
      sessionId: call.sessionId,
      trigger: call.trigger,
      run: {
        ...call.run,
        status: "completed",
        startedAt: call.run.requestedAt,
        completedAt: new Date().toISOString(),
        finalText,
      },
    });
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "tetherbox-channels-"));
    db = openDaemonDb(dir);
    connector = new FakeConnector();
    enqueued = [];
    const events = new DaemonEventBus();

    elicitations = new McpElicitationStore({ events });
    manager = new ChannelManager({
      config: { dataDir: dir, sessionsDir: join(dir, "sessions"), publicUrl: undefined },
      table: db.channels,
      sessions: db.sessions,
      events,
      elicitations,
      hasBot: (botId) => botId === BOT_ID,
      connect: async () => connector,
      debounceMs: 10,
      turns: () => ({
        enqueue(botId, trigger, options = {}) {
          const sessionId = options.sessionId ?? sessionIdSchema.parse(randomUUID());

          if (db.sessions.get(sessionId) === undefined) {
            db.sessions.create({
              id: sessionId,
              botId,
              title: "Inbox",
              triggerKind: "channel",
              model: null,
            });
          }

          const run = db.runs.create(runIdSchema.parse(randomUUID()), sessionId);

          enqueued.push({ botId, sessionId, trigger, run });

          return { sessionId, run, done: Promise.resolve() };
        },
      }),
    });
    await manager.start();
    channel = await manager.handlers().create({
      name: "Phone",
      botId: BOT_ID,
      credentials: { provider: "telegram", botToken: `123:${"a".repeat(35)}` },
      allowedPeers: [OWNER],
    });
  });

  afterEach(async () => {
    elicitations.stopAll();
    await manager.stop();
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("creates a connected channel with the provider account", () => {
    assert.equal(channel.account, "@tether_test_bot");
    assert.deepEqual(channel.status, { kind: "connected", transport: "polling" });
    assert.equal(channel.webhookUrl, null);
  });

  it("rejects peers that don't match the provider's ID format", async () => {
    await assert.rejects(
      manager.handlers().update(channel.id, { allowedPeers: [{ id: "+15551234567", name: null }] }),
      /isn't a Telegram chat ID/,
    );
  });

  it("coalesces a burst of texts into one channel turn", async () => {
    connector.receive({ peer: OWNER, text: "hey" });
    connector.receive({ peer: OWNER, text: "can you check the build?" });
    await sleep(40);

    assert.equal(enqueued.length, 1);
    assert.deepEqual(enqueued[0]?.trigger, {
      kind: "channel",
      provider: "telegram",
      peerName: "Sam",
      text: "hey\n\ncan you check the build?",
      attachments: [],
    });
    assert.equal(connector.typing, 1);
    assert.equal(db.sessions.get(enqueued[0].sessionId)?.triggerKind, "channel");
  });

  it("ignores senders who aren't allowed and lists them as blocked", async () => {
    connector.receive({ peer: STRANGER, text: "let me in" });
    await sleep(40);

    assert.equal(enqueued.length, 0);
    const [listed] = await manager.handlers().list();

    assert.deepEqual(
      listed?.blockedSenders.map(({ peer }) => peer),
      [STRANGER],
    );
  });

  it("texts the final reply back and holds new texts until the turn settles", async () => {
    connector.receive({ peer: OWNER, text: "first" });
    await sleep(40);
    connector.receive({ peer: OWNER, text: "second" });
    await sleep(40);

    assert.equal(enqueued.length, 1);

    settle(0, "Build is green.");
    await sleep(40);

    assert.deepEqual(connector.sent, [{ peerId: OWNER.id, text: "Build is green." }]);
    assert.equal(enqueued.length, 2);
    assert.equal(enqueued[1]?.sessionId, enqueued[0]?.sessionId);
    assert.equal(connector.typing, 1);
  });

  it("stays silent when the reply is NO_REPLY", async () => {
    connector.receive({ peer: OWNER, text: "ping" });
    await sleep(40);
    settle(0, "NO_REPLY");
    await sleep(10);

    assert.deepEqual(connector.sent, []);
    assert.equal(connector.typing, 0);
  });

  it("describes the inbox as a channel surface", async () => {
    connector.receive({ peer: OWNER, text: "hi" });
    await sleep(40);

    const sessionId = enqueued[0]?.sessionId;

    assert.ok(sessionId !== undefined);
    assert.deepEqual(manager.surfaceFor(sessionId), {
      kind: "channel",
      provider: "telegram",
      peerName: "Sam",
    });
  });

  it("starts a fresh inbox after the idle window and archives the old one", async () => {
    connector.receive({ peer: OWNER, text: "old" });
    await sleep(40);
    settle(0, null);

    const oldSession = enqueued[0]?.sessionId;

    assert.ok(oldSession !== undefined);
    db.channels.upsertInbox({
      channelId: channel.id,
      peer: OWNER,
      sessionId: oldSession,
      lastMessageAt: new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString(),
    });
    connector.receive({ peer: OWNER, text: "new" });
    await sleep(40);

    assert.notEqual(enqueued[1]?.sessionId, oldSession);
    assert.notEqual(db.sessions.get(oldSession)?.archivedAt, null);
  });

  it("starts a new conversation on /new", async () => {
    connector.receive({ peer: OWNER, text: "hello" });
    await sleep(40);
    settle(0, null);
    connector.receive({ peer: OWNER, text: "/new" });
    await sleep(10);

    assert.equal(db.channels.getInbox(channel.id, OWNER.id), undefined);
    assert.deepEqual(connector.sent.at(-1), {
      peerId: OWNER.id,
      text: "Started a new conversation.",
    });
  });

  it("still texts the reply of a turn that was running when /new arrived", async () => {
    connector.receive({ peer: OWNER, text: "check the build" });
    await sleep(40);
    connector.receive({ peer: OWNER, text: "/new" });
    await sleep(10);
    settle(0, "Build is green.");
    await sleep(10);

    assert.deepEqual(connector.sent.at(-1), { peerId: OWNER.id, text: "Build is green." });
    assert.equal(connector.typing, 0);
  });

  it("texts an MCP approval and answers it from the reply", async () => {
    connector.receive({ peer: OWNER, text: "email alice" });
    await sleep(40);

    const response = requestElicitation(0, {
      message: "Allow Gmail to send an email to alice@example.com?",
      requestedSchema: {
        type: "object",
        properties: {
          approval_choice: {
            type: "string",
            title: "Approval",
            enum: ["ALLOW_ONCE", "DENY_ONCE"],
            enumNames: ["Allow once", "Don't allow"],
          },
        },
        required: ["approval_choice"],
      },
    });

    await sleep(10);
    assert.equal(connector.typing, 0);
    assert.equal(
      connector.sent.at(-1)?.text,
      "gmail is asking:\nAllow Gmail to send an email to alice@example.com?\n\n" +
        "Approval\n1. Allow once\n2. Don't allow\nReply with a number.\n\n" +
        "Reply CANCEL to stop at any point.",
    );

    connector.receive({ peer: OWNER, text: "3" });
    await sleep(10);
    assert.match(connector.sent.at(-1)?.text ?? "", /^That isn't one of the options\./);

    connector.receive({ peer: OWNER, text: "1" });

    assert.deepEqual(await response, {
      action: "accept",
      content: { approval_choice: "ALLOW_ONCE" },
    });
    await sleep(40);
    assert.equal(enqueued.length, 1);
    assert.equal(connector.typing, 1);
  });

  it("asks queued approvals one at a time and declines on NO", async () => {
    connector.receive({ peer: OWNER, text: "do two things" });
    await sleep(40);

    const empty = { type: "object" as const, properties: {} };
    const first = requestElicitation(0, { message: "Run step one?", requestedSchema: empty });
    const second = requestElicitation(0, { message: "Run step two?", requestedSchema: empty });

    await sleep(10);
    assert.equal(connector.sent.length, 1);

    connector.receive({ peer: OWNER, text: "yes" });
    assert.deepEqual(await first, { action: "accept", content: {} });
    await sleep(10);
    assert.match(connector.sent.at(-1)?.text ?? "", /Run step two\?/);

    connector.receive({ peer: OWNER, text: "no" });
    assert.deepEqual(await second, { action: "decline" });
  });

  it("stops treating texts as answers once the approval resolves elsewhere", async () => {
    connector.receive({ peer: OWNER, text: "email alice" });
    await sleep(40);

    const run = enqueued[0]?.run;

    assert.ok(run !== undefined);
    const response = requestElicitation(0, {
      message: "Send it?",
      requestedSchema: { type: "object", properties: {} },
    });

    elicitations.cancelRun(run.id);
    assert.deepEqual(await response, { action: "cancel" });

    settle(0, null);
    connector.receive({ peer: OWNER, text: "yes" });
    await sleep(40);
    assert.equal(enqueued.length, 2);
  });

  it("cancels an open approval on /new so the next text starts a turn", async () => {
    connector.receive({ peer: OWNER, text: "draft email" });
    await sleep(40);

    const response = requestElicitation(0, {
      message: "Send it?",
      requestedSchema: { type: "object", properties: {} },
    });

    await sleep(10);
    connector.receive({ peer: OWNER, text: "/new" });
    assert.deepEqual(await response, { action: "cancel" });
    assert.equal(connector.typing, 1);

    connector.receive({ peer: OWNER, text: "yes" });
    await sleep(40);
    assert.equal(enqueued.length, 1);

    settle(0, null);
    await sleep(40);
    assert.equal(enqueued.length, 2);
    assert.notEqual(enqueued[1]?.sessionId, enqueued[0]?.sessionId);
  });

  it("removes the provider webhook when disabled and reconnects when enabled", async () => {
    const disabled = await manager.handlers().update(channel.id, { enabled: false });

    assert.deepEqual(disabled.status, { kind: "disabled" });
    assert.equal(connector.unregistered, 1);

    const enabled = await manager.handlers().update(channel.id, { enabled: true });

    assert.deepEqual(enabled.status, { kind: "connected", transport: "polling" });
  });

  it("rejects webhooks that fail provider verification", () => {
    assert.equal(manager.handleWebhook(channel.id, new Headers(), Buffer.from("{}")), "not_found");
    assert.equal(
      manager.handleWebhook(channel.id, new Headers({ "x-secret": SECRET }), Buffer.from("{}")),
      "accepted",
    );
  });
});

describe("splitReply", () => {
  it("splits long replies on line breaks", () => {
    const text = `${"a".repeat(60)}\n${"b".repeat(60)}`;

    assert.deepEqual(splitReply(text, 100), ["a".repeat(60), "b".repeat(60)]);
  });

  it("hard-splits text without line breaks", () => {
    assert.deepEqual(splitReply("x".repeat(250), 100), [
      "x".repeat(100),
      "x".repeat(100),
      "x".repeat(50),
    ]);
  });
});
