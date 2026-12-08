import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  botIdSchema,
  entryNameSchema,
  runIdSchema,
  sessionIdSchema,
  type McpElicitationRequestedSchema,
} from "@tetherbox/core";
import { ElicitationDialog, type DialogStep } from "./elicitation-dialog.ts";

function textOf(step: DialogStep): string {
  assert.equal(step.kind, "ask");

  return step.text;
}

function dialogFor(requestedSchema: McpElicitationRequestedSchema): ElicitationDialog {
  return new ElicitationDialog({
    id: "e1",
    botId: botIdSchema.parse("assistant"),
    sessionId: sessionIdSchema.parse("11111111-1111-4111-8111-111111111111"),
    runId: runIdSchema.parse("22222222-2222-4222-8222-222222222222"),
    serverName: entryNameSchema.parse("linear"),
    message: "Create the issue?",
    requestedSchema,
    createdAt: new Date().toISOString(),
  });
}

describe("ElicitationDialog", () => {
  it("asks each field in turn and accepts the collected content", () => {
    const dialog = dialogFor({
      type: "object",
      properties: {
        priority: { type: "integer", minimum: 1, maximum: 4 },
        labels: { type: "array", items: { type: "string", enum: ["bug", "infra", "docs"] } },
        notify: { type: "boolean" },
        note: { type: "string" },
      },
      required: ["priority", "notify"],
    });

    assert.match(dialog.opening(), /Priority\nReply with a whole number from 1 to 4\./);
    assert.match(textOf(dialog.answer("9")), /^"Priority" must be at most 4\./);
    assert.deepEqual(dialog.answer("2"), {
      kind: "ask",
      text: "Labels\n1. bug\n2. infra\n3. docs\nReply with numbers separated by commas. Reply SKIP to leave it blank.",
    });
    assert.equal(dialog.answer("1, docs").kind, "ask");
    assert.equal(dialog.answer("maybe").kind, "ask");
    assert.equal(dialog.answer("YES").kind, "ask");
    assert.deepEqual(dialog.answer("skip"), {
      kind: "done",
      response: {
        action: "accept",
        content: { priority: 2, labels: ["bug", "docs"], notify: true },
      },
    });
  });

  it("re-asks a field when the value breaks its constraints", () => {
    const dialog = dialogFor({
      type: "object",
      properties: { priority: { type: "integer", minimum: 1, maximum: 4 } },
      required: ["priority"],
    });

    assert.deepEqual(dialog.answer("2.5"), {
      kind: "ask",
      text: '"Priority" must be a whole number.\n\nPriority\nReply with a whole number from 1 to 4.',
    });
  });

  it("cancels on CANCEL", () => {
    const dialog = dialogFor({
      type: "object",
      properties: { note: { type: "string" } },
      required: ["note"],
    });

    assert.deepEqual(dialog.answer("Cancel"), { kind: "done", response: { action: "cancel" } });
  });
});
