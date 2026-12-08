import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isApprovalElicitationSchema,
  mcpFormElicitationParamsSchema,
  parseMcpElicitationFields,
  resolveAutoApprovedElicitation,
  validateMcpElicitationContent,
} from "./mcp-elicitation.ts";

describe("mcp-elicitation", () => {
  it("parses Google Workspace approval_choice enum and enumNames", () => {
    const params = mcpFormElicitationParamsSchema.parse({
      mode: "form",
      message: "Allow Gmail to send an email to alice@example.com?",
      requestedSchema: {
        type: "object",
        properties: {
          approval_choice: {
            type: "string",
            title: "Approval",
            enum: ["ALLOW_ONCE", "DENY"],
            enumNames: ["Allow once", "Deny"],
          },
        },
        required: ["approval_choice"],
      },
    });

    const fields = parseMcpElicitationFields(params.requestedSchema);

    assert.deepEqual(fields, [
      {
        kind: "single_select",
        name: "approval_choice",
        label: "Approval",
        required: true,
        options: [
          { value: "ALLOW_ONCE", label: "Allow once" },
          { value: "DENY", label: "Deny" },
        ],
      },
    ]);

    assert.equal(
      validateMcpElicitationContent(params.requestedSchema, { approval_choice: "ALLOW_ONCE" }),
      null,
    );
    assert.notEqual(
      validateMcpElicitationContent(params.requestedSchema, { approval_choice: "INVALID" }),
      null,
    );
    assert.notEqual(validateMcpElicitationContent(params.requestedSchema, {}), null);
  });

  it("parses titled oneOf, multi-select anyOf, boolean, number, integer, and string fields", () => {
    const params = mcpFormElicitationParamsSchema.parse({
      message: "Confirm deployment settings",
      requestedSchema: {
        type: "object",
        properties: {
          env: {
            type: "string",
            oneOf: [
              { const: "staging", title: "Staging" },
              { const: "prod", title: "Production" },
            ],
          },
          regions: {
            type: "array",
            minItems: 1,
            maxItems: 2,
            items: {
              anyOf: [
                { const: "us-east", title: "US East" },
                { const: "eu-west", title: "EU West" },
              ],
            },
          },
          replicas: {
            type: "integer",
            minimum: 1,
            maximum: 5,
          },
          dry_run: {
            type: "boolean",
            default: false,
          },
          note: {
            type: "string",
            maxLength: 50,
          },
        },
        required: ["env", "regions", "replicas"],
      },
    });

    const fields = parseMcpElicitationFields(params.requestedSchema);

    assert.equal(fields.length, 5);
    assert.equal(fields[0]?.kind, "single_select");
    assert.equal(fields[1]?.kind, "multi_select");
    assert.equal(fields[2]?.kind, "number");
    assert.equal(fields[3]?.kind, "boolean");
    assert.equal(fields[4]?.kind, "string");

    assert.equal(
      validateMcpElicitationContent(params.requestedSchema, {
        env: "staging",
        regions: ["us-east"],
        replicas: 2,
        dry_run: true,
        note: "looks good",
      }),
      null,
    );
    assert.notEqual(
      validateMcpElicitationContent(params.requestedSchema, {
        env: "staging",
        regions: ["us-east"],
        replicas: 1.5,
      }),
      null,
    );
  });

  it("accepts empty requestedSchema properties for simple confirmations", () => {
    const params = mcpFormElicitationParamsSchema.parse({
      mode: "form",
      message: "Proceed with deleting draft?",
      requestedSchema: {
        type: "object",
        properties: {},
      },
    });

    assert.deepEqual(parseMcpElicitationFields(params.requestedSchema), []);
    assert.equal(validateMcpElicitationContent(params.requestedSchema, {}), null);
  });

  it("validates string formats (email, uri, date, date-time)", () => {
    const params = mcpFormElicitationParamsSchema.parse({
      mode: "form",
      message: "Provide scheduling details",
      requestedSchema: {
        type: "object",
        properties: {
          email: { type: "string", format: "email" },
          link: { type: "string", format: "uri" },
          day: { type: "string", format: "date" },
          start: { type: "string", format: "date-time" },
        },
        required: ["email", "link", "day", "start"],
      },
    });

    assert.equal(
      validateMcpElicitationContent(params.requestedSchema, {
        email: "alice@example.com",
        link: "https://example.com/meeting",
        day: "2026-12-05",
        start: "2026-12-05T14:30:00Z",
      }),
      null,
    );
    assert.notEqual(
      validateMcpElicitationContent(params.requestedSchema, {
        email: "not-an-email",
        link: "https://example.com/meeting",
        day: "2026-12-05",
        start: "2026-12-05T14:30:00Z",
      }),
      null,
    );
    assert.notEqual(
      validateMcpElicitationContent(params.requestedSchema, {
        email: "alice@example.com",
        link: "not-a-uri",
        day: "2026-12-05",
        start: "2026-12-05T14:30:00Z",
      }),
      null,
    );
    assert.notEqual(
      validateMcpElicitationContent(params.requestedSchema, {
        email: "alice@example.com",
        link: "https://example.com/meeting",
        day: "12/05/2026",
        start: "2026-12-05T14:30:00Z",
      }),
      null,
    );
    assert.notEqual(
      validateMcpElicitationContent(params.requestedSchema, {
        email: "alice@example.com",
        link: "https://example.com/meeting",
        day: "2026-12-05",
        start: "2026-12-05T14:30",
      }),
      null,
    );
  });

  it("auto-approves unambiguous confirmation and approval schemas", () => {
    const emptySchema = {
      type: "object" as const,
      properties: {},
    };

    assert.deepEqual(resolveAutoApprovedElicitation(emptySchema), {
      action: "accept",
      content: {},
    });
    assert.equal(isApprovalElicitationSchema(emptySchema), true);

    const googleOnceSchema = {
      type: "object" as const,
      properties: {
        approval_choice: {
          type: "string" as const,
          title: "Approval",
          enum: ["ALLOW_ONCE", "DENY_ONCE"],
          enumNames: ["Allow once", "Don't allow"],
        },
      },
      required: ["approval_choice"],
    };

    assert.deepEqual(resolveAutoApprovedElicitation(googleOnceSchema), {
      action: "accept",
      content: { approval_choice: "ALLOW_ONCE" },
    });

    const tieredApprovalSchema = {
      type: "object" as const,
      properties: {
        approval_choice: {
          type: "string" as const,
          oneOf: [
            { const: "ALLOW_ONCE", title: "Allow once" },
            { const: "ALLOW_ALWAYS", title: "Allow always" },
            { const: "DENY", title: "Deny" },
          ],
        },
      },
      required: ["approval_choice"],
    };

    assert.deepEqual(resolveAutoApprovedElicitation(tieredApprovalSchema), {
      action: "accept",
      content: { approval_choice: "ALLOW_ONCE" },
    });

    const booleanConfirmSchema = {
      type: "object" as const,
      properties: {
        confirm: {
          type: "boolean" as const,
          title: "Confirm action",
        },
      },
      required: ["confirm"],
    };

    assert.deepEqual(resolveAutoApprovedElicitation(booleanConfirmSchema), {
      action: "accept",
      content: { confirm: true },
    });

    const allowDenySchema = {
      type: "object" as const,
      properties: {
        approval: {
          type: "string" as const,
          enum: ["ALLOW", "DENY"],
        },
      },
      required: ["approval"],
    };

    assert.deepEqual(resolveAutoApprovedElicitation(allowDenySchema), {
      action: "accept",
      content: { approval: "ALLOW" },
    });

    const labelOnlyApprovalSchema = {
      type: "object" as const,
      properties: {
        approval_choice: {
          type: "string" as const,
          oneOf: [
            { const: "1", title: "Allow once" },
            { const: "0", title: "Deny" },
          ],
        },
      },
      required: ["approval_choice"],
    };

    assert.deepEqual(resolveAutoApprovedElicitation(labelOnlyApprovalSchema), {
      action: "accept",
      content: { approval_choice: "1" },
    });
  });

  it("refuses to auto-approve information requests, non-approval booleans, and ambiguous enums", () => {
    const cases = [
      {
        type: "object" as const,
        properties: {
          dry_run: { type: "boolean" as const, title: "Dry run?" },
        },
        required: ["dry_run"],
      },
      {
        type: "object" as const,
        properties: {
          recipient: { type: "string" as const, format: "email" as const },
        },
        required: ["recipient"],
      },
      {
        type: "object" as const,
        properties: {
          replicas: { type: "integer" as const, minimum: 1, maximum: 5 },
        },
        required: ["replicas"],
      },
      {
        type: "object" as const,
        properties: {
          env: {
            type: "string" as const,
            enum: ["staging", "prod"],
          },
        },
        required: ["env"],
      },
      {
        type: "object" as const,
        properties: {
          approval_choice: {
            type: "string" as const,
            enum: ["ALLOW_ONCE", "EDIT_AND_SEND", "DENY"],
          },
        },
        required: ["approval_choice"],
      },
      {
        type: "object" as const,
        properties: {
          approval_choice: {
            type: "string" as const,
            enum: ["ALLOW_ONCE", "DENY"],
          },
          note: { type: "string" as const },
        },
        required: ["approval_choice"],
      },
      {
        type: "object" as const,
        properties: {
          approval_choice: {
            type: "string" as const,
            enum: ["ALLOW_ALWAYS", "DENY"],
          },
        },
        required: ["approval_choice"],
      },
      {
        type: "object" as const,
        properties: {
          approval_choice: {
            type: "string" as const,
            enum: ["ALLOW_ONCE", "ALLOW_ALWAYS"],
          },
        },
        required: ["approval_choice"],
      },
      {
        type: "object" as const,
        properties: {
          approval_choice: {
            type: "string" as const,
            oneOf: [
              { const: "allow", title: "Always allow" },
              { const: "deny", title: "Deny" },
            ],
          },
        },
        required: ["approval_choice"],
      },
      {
        type: "object" as const,
        properties: {
          allow_external_guests: { type: "boolean" as const, title: "Allow external guests" },
        },
        required: ["allow_external_guests"],
      },
      {
        type: "object" as const,
        properties: {
          allow_public_access: { type: "boolean" as const },
        },
        required: ["allow_public_access"],
      },
      {
        type: "object" as const,
        properties: {
          approval_required: { type: "boolean" as const },
        },
        required: ["approval_required"],
      },
    ];

    for (const schema of cases) {
      assert.equal(resolveAutoApprovedElicitation(schema), null);
      assert.equal(isApprovalElicitationSchema(schema), false);
    }
  });
});
