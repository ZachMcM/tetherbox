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
});
