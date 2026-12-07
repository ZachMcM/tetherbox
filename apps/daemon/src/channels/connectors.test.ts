import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ConnectorContext } from "./connector.ts";
import { SendblueConnector } from "./sendblue.ts";
import { TelegramConnector } from "./telegram.ts";

interface Call {
  method: string;
  url: string;
  body: unknown;
}

const realFetch = globalThis.fetch;
const SECRET = "s".repeat(43);
let calls: Call[];
let respond: (call: Call) => unknown;

function context(webhookUrl: string | undefined): ConnectorContext {
  return {
    publicUrl: webhookUrl === undefined ? undefined : "https://vm.example.ts.net:8443",
    webhookUrl,
    onMessage: () => undefined,
  };
}

beforeEach(() => {
  calls = [];
  respond = () => ({});
  globalThis.fetch = async (input, init) => {
    const call: Call = {
      method: init?.method ?? "GET",
      url: String(input),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };

    calls.push(call);

    return Response.json(respond(call));
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("SendblueConnector", () => {
  const credentials = {
    apiKeyId: "key",
    apiSecretKey: "secret",
    fromNumber: "+15550001111",
    webhookSecret: SECRET,
  };
  const inbound = {
    message_handle: "handle-1",
    content: "hello",
    is_outbound: false,
    status: "RECEIVED",
    number: "+15552223333",
    from_number: "+15552223333",
    sendblue_number: "+15550001111",
    media_url: "",
    group_id: "",
  };
  const headers = new Headers({ "sb-signing-secret": SECRET });

  it("accepts inbound texts with the shared secret", async () => {
    respond = () => ({ webhooks: { receive: [] } });
    const connector = await SendblueConnector.connect(credentials);
    const result = connector.handleWebhook(headers, Buffer.from(JSON.stringify(inbound)));

    assert.equal(result.kind, "accepted");
    assert.deepEqual(
      result.kind === "accepted" ? result.messages.map(({ peer, text }) => ({ peer, text })) : [],
      [{ peer: { id: "+15552223333", name: null }, text: "hello" }],
    );
  });

  it("rejects a missing or wrong secret", async () => {
    respond = () => ({ webhooks: { receive: [] } });
    const connector = await SendblueConnector.connect(credentials);

    assert.equal(
      connector.handleWebhook(new Headers({ "sb-signing-secret": "nope" }), Buffer.from("{}")).kind,
      "rejected",
    );
  });

  it("drops outbound echoes, status updates, group texts, and other lines", async () => {
    respond = () => ({ webhooks: { receive: [] } });
    const connector = await SendblueConnector.connect(credentials);

    for (const payload of [
      { ...inbound, is_outbound: true },
      { ...inbound, status: "DELIVERED" },
      { ...inbound, group_id: "group-1" },
      { ...inbound, sendblue_number: "+15559999999" },
    ]) {
      assert.deepEqual(connector.handleWebhook(headers, Buffer.from(JSON.stringify(payload))), {
        kind: "accepted",
        messages: [],
      });
    }
  });

  it("registers the receive webhook once and reports when Funnel is off", async () => {
    respond = () => ({ webhooks: { receive: [] } });
    const connector = await SendblueConnector.connect(credentials);

    assert.deepEqual(await connector.sync(context(undefined)), { kind: "needs_public_url" });

    const url = "https://vm.example.ts.net:8443/channels/abc/webhook";

    calls = [];
    assert.deepEqual(await connector.sync(context(url)), {
      kind: "connected",
      transport: "webhook",
    });
    await connector.sync(context(url));

    assert.deepEqual(
      calls.map(({ method, url: called }) => `${method} ${new URL(called).pathname}`),
      ["GET /api/account/webhooks", "POST /api/account/webhooks"],
    );
    assert.deepEqual(calls[1]?.body, {
      type: "receive",
      webhooks: [{ url, secret: SECRET, sendblue_numbers: ["+15550001111"] }],
    });
  });
});

describe("TelegramConnector", () => {
  const credentials = { botToken: `123:${"a".repeat(35)}`, webhookSecret: SECRET };
  const update = {
    update_id: 7,
    message: {
      message_id: 1,
      chat: { id: 1001, type: "private" },
      from: { first_name: "Sam", last_name: "Lee" },
      text: "hi",
    },
  };
  const headers = new Headers({ "x-telegram-bot-api-secret-token": SECRET });

  beforeEach(() => {
    respond = ({ url }) =>
      url.endsWith("/getMe")
        ? { ok: true, result: { id: 1, username: "tether_bot" } }
        : { ok: true, result: true };
  });

  it("reads the bot username from getMe", async () => {
    const connector = await TelegramConnector.connect(credentials);

    assert.equal(connector.account, "@tether_bot");
  });

  it("accepts private messages with the secret token", async () => {
    const connector = await TelegramConnector.connect(credentials);
    const result = connector.handleWebhook(headers, Buffer.from(JSON.stringify(update)));

    assert.deepEqual(
      result.kind === "accepted" ? result.messages.map(({ peer, text }) => ({ peer, text })) : [],
      [{ peer: { id: "1001", name: "Sam Lee" }, text: "hi" }],
    );
  });

  it("ignores group chats and rejects a wrong secret", async () => {
    const connector = await TelegramConnector.connect(credentials);
    const group = { ...update, message: { ...update.message, chat: { id: -5, type: "group" } } };

    assert.deepEqual(connector.handleWebhook(headers, Buffer.from(JSON.stringify(group))), {
      kind: "accepted",
      messages: [],
    });
    assert.equal(
      connector.handleWebhook(new Headers(), Buffer.from(JSON.stringify(update))).kind,
      "rejected",
    );
  });

  it("sets the webhook with its secret when Funnel is on", async () => {
    const connector = await TelegramConnector.connect(credentials);
    const url = "https://vm.example.ts.net:8443/channels/abc/webhook";

    assert.deepEqual(await connector.sync(context(url)), {
      kind: "connected",
      transport: "webhook",
    });
    assert.deepEqual(calls.at(-1)?.body, {
      url,
      secret_token: SECRET,
      allowed_updates: ["message"],
      drop_pending_updates: false,
    });
    await connector.stop();
  });

  it("runs one polling loop when syncs overlap, and stop() ends it", async () => {
    let polling = 0;

    globalThis.fetch = async (input, init) => {
      const method = String(input).split("/").at(-1);

      if (method === "getMe") {
        return Response.json({ ok: true, result: { id: 1, username: "tether_bot" } });
      }

      if (method === "getUpdates") {
        polling += 1;
        await new Promise((resolve) => init?.signal?.addEventListener("abort", resolve));
        polling -= 1;
        throw new Error("aborted");
      }

      await new Promise((resolve) => setTimeout(resolve, 20));

      return Response.json({ ok: true, result: true });
    };

    const connector = await TelegramConnector.connect(credentials);

    await Promise.all([connector.sync(context(undefined)), connector.sync(context(undefined))]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(polling, 1);

    await connector.stop();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(polling, 0);
  });
});
