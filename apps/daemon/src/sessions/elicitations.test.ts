import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  botIdSchema,
  entryNameSchema,
  RpcError,
  runIdSchema,
  sessionIdSchema,
  type DaemonEvent,
  type RunContext,
} from "@tetherbox/core";
import { DaemonEventBus } from "../events.ts";
import { McpElicitationStore } from "./elicitations.ts";

const runContext: RunContext = {
  botId: botIdSchema.parse("assistant"),
  sessionId: sessionIdSchema.parse("11111111-1111-4111-8111-111111111111"),
  runId: runIdSchema.parse("22222222-2222-4222-8222-222222222222"),
};

const approvalSchema = {
  type: "object" as const,
  properties: {
    approval_choice: {
      type: "string" as const,
      enum: ["ALLOW_ONCE", "DENY"],
      enumNames: ["Allow once", "Deny"],
    },
  },
  required: ["approval_choice"],
};

describe("McpElicitationStore", () => {
  it("emits requested/resolved events and resolves with validated user response", async () => {
    const events = new DaemonEventBus();
    const seen: DaemonEvent[] = [];

    events.subscribe((event) => seen.push(event));

    const store = new McpElicitationStore({ events });
    const pendingPromise = store.request(runContext, {
      serverName: entryNameSchema.parse("google-workspace"),
      message: "Allow sending email?",
      requestedSchema: approvalSchema,
    });

    const requested = seen[0];

    assert.equal(requested?.kind, "mcp_elicitation_requested");
    assert.equal(store.pendingEvents().length, 1);

    const elicitationId = requested.elicitation.id;

    assert.throws(
      () =>
        store.respond(runContext.sessionId, elicitationId, {
          action: "accept",
          content: { approval_choice: "INVALID" },
        }),
      (error: unknown) => error instanceof RpcError && error.status === 400,
    );

    const ack = store.respond(runContext.sessionId, elicitationId, {
      action: "accept",
      content: { approval_choice: "ALLOW_ONCE" },
    });

    assert.deepEqual(ack, { resolved: true });
    assert.deepEqual(await pendingPromise, {
      action: "accept",
      content: { approval_choice: "ALLOW_ONCE" },
    });
    assert.equal(store.pendingEvents().length, 0);
    assert.equal(seen[1]?.kind, "mcp_elicitation_resolved");
  });

  it("cancels pending elicitation when run ends or abort signal fires", async () => {
    const events = new DaemonEventBus();
    const store = new McpElicitationStore({ events });
    const controller = new AbortController();

    const first = store.request(
      runContext,
      {
        serverName: entryNameSchema.parse("google-workspace"),
        message: "Confirm action?",
        requestedSchema: approvalSchema,
      },
      controller.signal,
    );

    controller.abort();
    assert.deepEqual(await first, { action: "cancel" });

    const second = store.request(runContext, {
      serverName: entryNameSchema.parse("google-workspace"),
      message: "Confirm second action?",
      requestedSchema: approvalSchema,
    });

    store.cancelRun(runContext.runId);
    assert.deepEqual(await second, { action: "cancel" });
    assert.equal(store.pendingEvents().length, 0);
  });

  it("auto-approves recognized approvals when policy is always_allow and still prompts for info forms", async () => {
    const events = new DaemonEventBus();
    const seen: DaemonEvent[] = [];

    events.subscribe((event) => seen.push(event));

    const gmail = entryNameSchema.parse("gmail");
    const gdrive = entryNameSchema.parse("gdrive");
    const store = new McpElicitationStore({
      events,
      getPolicy: (_botId, serverName) => (serverName === gmail ? "always_allow" : "ask"),
    });

    const approved = await store.request(runContext, {
      serverName: gmail,
      message: "Allow Gmail to send an email?",
      requestedSchema: approvalSchema,
    });

    assert.deepEqual(approved, {
      action: "accept",
      content: { approval_choice: "ALLOW_ONCE" },
    });
    assert.equal(seen.length, 0);
    assert.equal(store.pendingEvents().length, 0);

    const infoPromise = store.request(runContext, {
      serverName: gmail,
      message: "Provide recipient email",
      requestedSchema: {
        type: "object",
        properties: {
          recipient: { type: "string", format: "email" },
        },
        required: ["recipient"],
      },
    });

    assert.equal(seen[0]?.kind, "mcp_elicitation_requested");
    assert.equal(store.pendingEvents().length, 1);

    const infoId = seen[0]?.kind === "mcp_elicitation_requested" ? seen[0].elicitation.id : "";

    store.respond(runContext.sessionId, infoId, {
      action: "accept",
      content: { recipient: "alice@example.com" },
    });
    assert.deepEqual(await infoPromise, {
      action: "accept",
      content: { recipient: "alice@example.com" },
    });

    const otherServerPromise = store.request(runContext, {
      serverName: gdrive,
      message: "Allow Drive to share file?",
      requestedSchema: approvalSchema,
    });

    assert.equal(store.pendingEvents().length, 1);
    store.cancelRun(runContext.runId);
    assert.deepEqual(await otherServerPromise, { action: "cancel" });

    const aborted = new AbortController();

    aborted.abort();
    assert.deepEqual(
      await store.request(
        runContext,
        {
          serverName: gmail,
          message: "Allow Gmail to send an email?",
          requestedSchema: approvalSchema,
        },
        aborted.signal,
      ),
      { action: "cancel" },
    );
  });
});
