import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  STATELESS_PROTOCOL_VERSION,
  StreamableHttpTransport,
  type McpFetch,
} from "@earendil-works/pi-mcp";
import {
  entryNameSchema,
  mcpServerSchema,
  type McpElicitationCreateInput,
  type McpElicitationResponse,
} from "@tetherbox/core";
import { createElicitationClient, type LoadedMcpServer } from "./mcp.ts";

interface RecordedRpcRequest {
  protocolVersionHeader: string | null;
  method: string;
  params: Record<string, unknown> | undefined;
}

function createStatelessGoogleLikeFetch(): {
  fetch: McpFetch;
  requests: RecordedRpcRequest[];
} {
  const requests: RecordedRpcRequest[] = [];

  const fetchImpl: McpFetch = async (_input, init) => {
    const headers = new Headers(init?.headers);
    const body = JSON.parse(String(init?.body)) as {
      id?: string | number;
      method: string;
      params?: Record<string, unknown>;
    };

    requests.push({
      protocolVersionHeader: headers.get("mcp-protocol-version"),
      method: body.method,
      params: body.params,
    });

    if (body.method === "initialize") {
      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        error: {
          code: -32601,
          message: "Method not found: initialize",
        },
      });
    }

    if (body.method === "server/discover") {
      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          supportedVersions: [STATELESS_PROTOCOL_VERSION],
          capabilities: { tools: {} },
          _meta: {
            "io.modelcontextprotocol/serverInfo": {
              name: "google-workspace-mcp",
              version: "1.0.0",
            },
          },
        },
      });
    }

    if (body.method === "tools/call") {
      const requestState = body.params?.requestState;
      const inputResponses = body.params?.inputResponses as
        | Record<string, { action?: string; content?: Record<string, unknown> }>
        | undefined;

      if (requestState === undefined) {
        return Response.json({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            resultType: "input_required",
            requestState: "opaque-google-state-token",
            inputRequests: {
              approval: {
                method: "elicitation/create",
                params: {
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
                },
              },
            },
          },
        });
      }

      assert.equal(requestState, "opaque-google-state-token");
      const approval = inputResponses?.approval;

      if (approval?.action === "accept" && approval.content?.approval_choice === "ALLOW_ONCE") {
        return Response.json({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            resultType: "complete",
            content: [{ type: "text", text: "Email sent." }],
          },
        });
      }

      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          resultType: "complete",
          isError: true,
          content: [{ type: "text", text: `Action not approved (${approval?.action ?? "none"}).` }],
        },
      });
    }

    throw new Error(`Unexpected MCP method: ${body.method}`);
  };

  return { fetch: fetchImpl, requests };
}

function makeServer(): LoadedMcpServer {
  return {
    name: entryNameSchema.parse("google-workspace"),
    config: mcpServerSchema.parse({
      url: "https://workspace.googleapis.com/mcp/v1",
      protocol: "auto",
    }),
  };
}

describe("createElicitationClient stateless form elicitation", () => {
  it("advertises form elicitation capability and completes MRTR approval flow on accept", async () => {
    const { fetch, requests } = createStatelessGoogleLikeFetch();
    const seenInputs: McpElicitationCreateInput[] = [];
    const client = createElicitationClient(makeServer(), async (input) => {
      seenInputs.push(input);

      return {
        action: "accept",
        content: { approval_choice: "ALLOW_ONCE" },
      };
    });

    const transport = new StreamableHttpTransport({
      url: "https://workspace.googleapis.com/mcp/v1",
      fetch,
    });

    try {
      await client.connect(transport);
      assert.equal(client.protocolVersion, STATELESS_PROTOCOL_VERSION);

      const result = await client.callTool("send_email", { to: "alice@example.com" });

      assert.equal(result.isError, undefined);
      assert.deepEqual(result.content, [{ type: "text", text: "Email sent." }]);
      assert.equal(seenInputs.length, 1);
      assert.equal(seenInputs[0]?.serverName, "google-workspace");
      assert.equal(seenInputs[0]?.message, "Allow Gmail to send an email to alice@example.com?");

      const toolCalls = requests.filter((req) => req.method === "tools/call");

      assert.equal(toolCalls.length, 2);
      assert.equal(toolCalls[0]?.protocolVersionHeader, STATELESS_PROTOCOL_VERSION);
      const meta = toolCalls[0]?.params?.["_meta"] as Record<string, unknown> | undefined;

      assert.deepEqual(meta?.["io.modelcontextprotocol/clientCapabilities"], {
        elicitation: { form: {} },
      });
      assert.equal(toolCalls[1]?.params?.requestState, "opaque-google-state-token");
      assert.deepEqual(toolCalls[1]?.params?.inputResponses, {
        approval: {
          action: "accept",
          content: { approval_choice: "ALLOW_ONCE" },
        },
      });
    } finally {
      await client.close();
    }
  });

  it("forwards decline and cancel actions back to the stateless MCP server", async () => {
    for (const action of ["decline", "cancel"] as const) {
      const { fetch } = createStatelessGoogleLikeFetch();
      const client = createElicitationClient(
        makeServer(),
        async (): Promise<McpElicitationResponse> => ({ action }),
      );
      const transport = new StreamableHttpTransport({
        url: "https://workspace.googleapis.com/mcp/v1",
        fetch,
      });

      try {
        await client.connect(transport);
        const result = await client.callTool("send_email", { to: "alice@example.com" });

        assert.equal(result.isError, true);
        assert.deepEqual(result.content, [
          { type: "text", text: `Action not approved (${action}).` },
        ]);
      } finally {
        await client.close();
      }
    }
  });
});
