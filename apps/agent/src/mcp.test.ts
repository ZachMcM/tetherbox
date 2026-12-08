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
  id?: string | number;
  protocolVersionHeader: string | null;
  method: string;
  params: Record<string, unknown> | undefined;
}

const GMAIL_URL = "https://gmailmcp.googleapis.com/mcp/v1";
const filteredSearchPage = {
  threads: [],
  nextPageToken: "synthetic-next-page",
  omittedContent: {
    omittedReasonCounts: [{ reason: "DATA_PROTECTION_POLICY", omittedCount: 2 }],
  },
};

function createStatelessGoogleLikeFetch({ acceptsLegacyInitialize = false } = {}): {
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
      ...(body.id === undefined ? {} : { id: body.id }),
      protocolVersionHeader: headers.get("mcp-protocol-version"),
      method: body.method,
      params: body.params,
    });

    if (body.method === "initialize") {
      if (acceptsLegacyInitialize) {
        return Response.json({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-11-25",
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "StatelessServer", version: "ESF" },
          },
        });
      }

      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        error: {
          code: -32601,
          message: "Method not found: initialize",
        },
      });
    }

    if (body.method === "notifications/initialized") {
      return new Response(null, { status: 202 });
    }

    if (body.method === "server/discover") {
      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          supportedVersions: ["2025-11-25", STATELESS_PROTOCOL_VERSION],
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
      if (body.params?.name === "search_threads") {
        return Response.json({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            resultType: "complete",
            content: [{ type: "text", text: JSON.stringify(filteredSearchPage) }],
            structuredContent: filteredSearchPage,
          },
        });
      }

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
              approval_choice: {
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
                        enum: ["ALLOW_ONCE", "DENY_ONCE"],
                        enumNames: ["Allow once", "Don't allow"],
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
      const approval = inputResponses?.approval_choice;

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

function createUrlElicitationFetch(): McpFetch {
  return async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as {
      id?: string | number;
      method: string;
    };

    if (body.method === "server/discover") {
      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          supportedVersions: [STATELESS_PROTOCOL_VERSION],
          capabilities: { tools: {} },
        },
      });
    }

    if (body.method === "tools/call") {
      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          resultType: "input_required",
          requestState: "state-url",
          inputRequests: {
            auth: {
              method: "elicitation/create",
              params: {
                mode: "url",
                elicitationId: "elicit-1",
                url: "https://example.com/authorize",
                message: "Sign in to continue",
              },
            },
          },
        },
      });
    }

    throw new Error(`Unexpected MCP method: ${body.method}`);
  };
}

function makeServer(
  url = GMAIL_URL,
  protocol?: LoadedMcpServer["config"]["protocol"],
): LoadedMcpServer {
  return {
    name: entryNameSchema.parse("gmail"),
    config: mcpServerSchema.parse({ url, protocol }),
  };
}

describe("createElicitationClient stateless form elicitation", () => {
  it("defaults the built-in Google Workspace endpoints to stateless discovery", async () => {
    for (const host of ["gmailmcp", "calendarmcp", "drivemcp"]) {
      for (const path of ["v1", "v1self"]) {
        const url = `https://${host}.googleapis.com/mcp/${path}`;
        const { fetch, requests } = createStatelessGoogleLikeFetch({
          acceptsLegacyInitialize: true,
        });
        const client = createElicitationClient(makeServer(url), async () => {
          assert.fail("Discovery must not request elicitation");
        });

        try {
          await client.connect(new StreamableHttpTransport({ url, fetch }));
          assert.equal(client.protocolVersion, STATELESS_PROTOCOL_VERSION, url);
          assert.deepEqual(
            requests.map((req) => req.method),
            ["server/discover"],
            url,
          );
        } finally {
          await client.close();
        }
      }
    }
  });

  it("keeps legacy negotiation for explicit auto and other endpoints", async () => {
    for (const server of [
      makeServer(GMAIL_URL, "auto"),
      makeServer("https://gmailmcp.googleapis.com/other"),
      makeServer("https://gmailmcp.googleapis.com.example.com/mcp/v1"),
    ]) {
      const { fetch, requests } = createStatelessGoogleLikeFetch({ acceptsLegacyInitialize: true });
      const { url } = server.config;
      const client = createElicitationClient(server, async () => {
        assert.fail("Initialization must not request elicitation");
      });

      try {
        await client.connect(new StreamableHttpTransport({ url, fetch }));
        assert.equal(client.protocolVersion, "2025-11-25", url);
        assert.deepEqual(
          requests.map((req) => req.method),
          ["initialize", "notifications/initialized"],
          url,
        );
      } finally {
        await client.close();
      }
    }
  });

  it("advertises form elicitation capability and completes MRTR approval flow on accept", async () => {
    const { fetch, requests } = createStatelessGoogleLikeFetch({ acceptsLegacyInitialize: true });
    const seenInputs: McpElicitationCreateInput[] = [];
    const client = createElicitationClient(makeServer(), async (input) => {
      seenInputs.push(input);

      return {
        action: "accept",
        content: { approval_choice: "ALLOW_ONCE" },
      };
    });

    const transport = new StreamableHttpTransport({
      url: GMAIL_URL,
      fetch,
    });

    try {
      await client.connect(transport);
      assert.equal(client.protocolVersion, STATELESS_PROTOCOL_VERSION);

      const args = { to: "alice@example.com" };
      const result = await client.callTool("send_message", args);

      assert.equal(result.isError, undefined);
      assert.deepEqual(result.content, [{ type: "text", text: "Email sent." }]);
      assert.equal(seenInputs.length, 1);
      assert.equal(seenInputs[0]?.serverName, "gmail");
      assert.equal(seenInputs[0]?.message, "Allow Gmail to send an email to alice@example.com?");

      const toolCalls = requests.filter((req) => req.method === "tools/call");

      assert.deepEqual(
        requests.map((req) => req.method),
        ["server/discover", "tools/call", "tools/call"],
      );
      const [initial, retry] = toolCalls;
      const meta = {
        "io.modelcontextprotocol/protocolVersion": STATELESS_PROTOCOL_VERSION,
        "io.modelcontextprotocol/clientInfo": { name: "tetherbox", version: "1.0.0" },
        "io.modelcontextprotocol/clientCapabilities": {
          elicitation: { form: {} },
        },
      };

      assert.equal(initial?.protocolVersionHeader, STATELESS_PROTOCOL_VERSION);
      assert.equal(retry?.protocolVersionHeader, STATELESS_PROTOCOL_VERSION);
      assert.notEqual(initial?.id, retry?.id);
      assert.deepEqual(initial?.params, { name: "send_message", arguments: args, _meta: meta });
      assert.deepEqual(retry?.params, {
        name: "send_message",
        arguments: args,
        _meta: meta,
        requestState: "opaque-google-state-token",
        inputResponses: {
          approval_choice: {
            action: "accept",
            content: { approval_choice: "ALLOW_ONCE" },
          },
        },
      });
    } finally {
      await client.close();
    }
  });

  it("returns Gmail policy omissions as a completed result without prompting or retrying", async () => {
    const { fetch, requests } = createStatelessGoogleLikeFetch({ acceptsLegacyInitialize: true });
    const client = createElicitationClient(makeServer(), async () => {
      assert.fail("A completed search must not request elicitation");
    });

    try {
      await client.connect(new StreamableHttpTransport({ url: GMAIL_URL, fetch }));
      const result = await client.callTool("search_threads", { query: "subject:synthetic" });

      assert.deepEqual(result, {
        resultType: "complete",
        content: [{ type: "text", text: JSON.stringify(filteredSearchPage) }],
        structuredContent: filteredSearchPage,
      });
      assert.deepEqual(
        requests.map((req) => req.method),
        ["server/discover", "tools/call"],
      );
      assert.deepEqual(requests[1]?.params, {
        name: "search_threads",
        arguments: { query: "subject:synthetic" },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": STATELESS_PROTOCOL_VERSION,
          "io.modelcontextprotocol/clientInfo": { name: "tetherbox", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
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
        makeServer("https://example.com/mcp"),
        async (): Promise<McpElicitationResponse> => ({ action }),
      );
      const transport = new StreamableHttpTransport({
        url: "https://example.com/mcp",
        fetch,
      });

      try {
        await client.connect(transport);
        const result = await client.callTool("send_message", { to: "alice@example.com" });

        assert.equal(result.isError, true);
        assert.deepEqual(result.content, [
          { type: "text", text: `Action not approved (${action}).` },
        ]);
      } finally {
        await client.close();
      }
    }
  });

  it("rejects mode=url elicitations without invoking requestElicitation", async () => {
    const fetch = createUrlElicitationFetch();

    const client = createElicitationClient(makeServer(), async () => {
      assert.fail("URL elicitation must not invoke requestElicitation");
    });

    try {
      await client.connect(new StreamableHttpTransport({ url: GMAIL_URL, fetch }));
      await assert.rejects(
        () => client.callTool("send_message", { to: "alice@example.com" }),
        /Unsupported elicitation request/,
      );
    } finally {
      await client.close();
    }
  });
});
