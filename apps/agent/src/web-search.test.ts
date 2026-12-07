import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import { createWebSearchTool } from "./web-search.ts";

const SOURCE = { title: "Node.js 26.14.0", url: "https://nodejs.org/en/blog/release/v26.14.0" };

const STREAM_WITH_EMPTY_FINAL_OUTPUT = [
  {
    type: "response.output_item.done",
    item: {
      type: "web_search_call",
      action: { type: "search", sources: [{ type: "url", url: SOURCE.url }] },
    },
  },
  {
    type: "response.output_item.done",
    item: {
      type: "message",
      content: [
        {
          type: "output_text",
          text: "The latest LTS is Node.js 26.14.0.",
          annotations: [{ type: "url_citation", ...SOURCE }],
        },
      ],
    },
  },
  { type: "response.completed", response: { output: [] } },
];

let server: Server;
let origin: string;

before(async () => {
  server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/event-stream" });

    for (const event of STREAM_WITH_EMPTY_FINAL_OUTPUT) {
      response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    }

    response.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const address = server.address();

  assert.ok(address !== null && typeof address === "object");

  origin = `http://127.0.0.1:${address.port}`;
});

after(() => {
  server.close();
});

test("openai-responses web search reads streamed output items when the final output is empty", async () => {
  const tool = createWebSearchTool("openai-responses");
  const ctx = {
    model: {
      id: "gpt-test",
      api: "openai-responses",
      provider: "openai",
      baseUrl: origin,
      reasoning: false,
    },
    modelRegistry: {
      getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "sk-test", headers: {} }),
    },
    sessionManager: { getSessionId: () => "session-1" },
  };

  const result = await tool.execute(
    "call-1",
    { query: "latest node" } as never,
    undefined,
    undefined,
    ctx as never,
  );
  const [content] = result.content;

  assert.equal(content?.type, "text");
  assert.equal(
    content.type === "text" ? content.text : "",
    `The latest LTS is Node.js 26.14.0.\n\nSources:\n1. ${SOURCE.title} — ${SOURCE.url}`,
  );
});
