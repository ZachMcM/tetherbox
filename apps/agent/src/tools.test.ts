import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  integrationsLayout,
  type BotValidation,
  type InternalClient,
  type ModuleContext,
} from "@tetherbox/core";
import { Value } from "typebox/value";
import { createBuiltinTools } from "./tools.ts";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const ROUTES: Record<string, { status: number; contentType: string; body: string | Buffer }> = {
  "/notes.txt": { status: 200, contentType: "text/plain", body: "hello from notes" },
  "/private": { status: 403, contentType: "text/plain", body: "no" },
  "/pixel.png": { status: 200, contentType: "image/png", body: PNG_1X1 },
};

let server: Server;
let origin: string;
let workDir: string;

before(async () => {
  workDir = await mkdtemp(join(tmpdir(), "tetherbox-tools-"));
  server = createServer((request, response) => {
    const route = ROUTES[request.url ?? ""];

    if (route === undefined) {
      response.writeHead(404).end();
    } else {
      response.writeHead(route.status, { "content-type": route.contentType }).end(route.body);
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();

  assert.ok(address !== null && typeof address === "object");
  origin = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server.close();
  await rm(workDir, { recursive: true, force: true });
});

function builtinTool(
  name: string,
  fetchWithSecret: ModuleContext["fetchWithSecret"] = () => {
    throw new Error("unexpected fetchWithSecret call");
  },
  client: InternalClient = {} as InternalClient,
  integrationsDir = workDir,
): ToolDefinition {
  const tool = createBuiltinTools(client, fetchWithSecret, workDir, workDir, integrationsDir).find(
    (candidate) => candidate.name === name,
  );

  assert.ok(tool, `missing tool ${name}`);

  return tool;
}

async function execute(tool: ToolDefinition, params: unknown) {
  return tool.execute("call-1", params as never, undefined, undefined, {} as never);
}

function textOf(result: Awaited<ReturnType<typeof execute>>): string {
  const [first] = result.content;

  assert.equal(first?.type, "text");

  return first.text;
}

function assertStructured(tool: ToolDefinition, result: Awaited<ReturnType<typeof execute>>) {
  assert.ok(tool.outputSchema, `${tool.name} declares no outputSchema`);
  assert.ok(
    Value.Check(tool.outputSchema, result.structuredContent),
    `${tool.name} structuredContent does not match its outputSchema`,
  );
}

test("web_fetch returns a page object as structuredContent and JSON text", async () => {
  const tool = builtinTool("web_fetch");
  const result = await execute(tool, { url: `${origin}/notes.txt` });

  assertStructured(tool, result);
  assert.deepEqual(result.structuredContent, {
    kind: "page",
    url: `${origin}/notes.txt`,
    status: 200,
    contentType: "text/plain",
    body: "hello from notes",
  });
  assert.deepEqual(JSON.parse(textOf(result)), result.structuredContent);
});

test("web_fetch returns a blocked object as structuredContent", async () => {
  const tool = builtinTool("web_fetch");
  const result = await execute(tool, { url: `${origin}/private` });

  assertStructured(tool, result);
  assert.partialDeepStrictEqual(result.structuredContent, { kind: "blocked", status: 403 });
});

test("web_fetch keeps the image attachment for the model and an image object in structuredContent", async () => {
  const tool = builtinTool("web_fetch");
  const result = await execute(tool, { url: `${origin}/pixel.png` });

  assertStructured(tool, result);
  assert.partialDeepStrictEqual(result.structuredContent, {
    kind: "image",
    url: `${origin}/pixel.png`,
  });
  assert.match(textOf(result), /^Fetched .+, saved to .+\.$/);
  assert.ok(result.content.some((part) => part.type === "image"));
});

test("fetch_with_secret returns status, headers, and body as structuredContent", async () => {
  const calls: { key: string; url: string; init: RequestInit | undefined }[] = [];
  const tool = builtinTool("fetch_with_secret", async (key, url, init) => {
    calls.push({ key, url: String(url), init });

    return new Response('{"ok":true}', {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  });
  const result = await execute(tool, {
    secretKey: "LINEAR_API_KEY",
    url: "https://api.linear.app/graphql",
    method: "POST",
    body: "{}",
  });

  assertStructured(tool, result);
  assert.deepEqual(result.structuredContent, {
    status: 201,
    headers: { "content-type": "application/json" },
    body: '{"ok":true}',
  });
  assert.deepEqual(JSON.parse(textOf(result)), result.structuredContent);
  assert.deepEqual(calls, [
    {
      key: "LINEAR_API_KEY",
      url: "https://api.linear.app/graphql",
      init: { method: "POST", body: "{}" },
    },
  ]);
});

test("fetch_with_secret marks a truncated body", async () => {
  const tool = builtinTool("fetch_with_secret", async () => new Response("x".repeat(40_000)));
  const result = await execute(tool, { secretKey: "LINEAR_API_KEY", url: "https://example.com" });

  assertStructured(tool, result);
  assert.deepEqual(result.structuredContent, {
    status: 200,
    headers: { "content-type": "text/plain;charset=UTF-8" },
    body: "x".repeat(32 * 1024),
    truncated: true,
  });
});

function mockValidateClient(validation: BotValidation): InternalClient {
  return {
    rpc: {
      bot: {
        validate: {
          $post: async () =>
            new Response(JSON.stringify(validation), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
        },
      },
    },
  } as unknown as InternalClient;
}

test("validate_bot returns structured validation results matching its outputSchema", async () => {
  const integrationsDir = await mkdtemp(join(workDir, "integrations-"));
  const goodDir = join(integrationsDir, integrationsLayout.modulesDir, "good");
  const badDir = join(integrationsDir, integrationsLayout.modulesDir, "bad");

  await mkdir(goodDir, { recursive: true });
  await mkdir(badDir, { recursive: true });
  await writeFile(
    join(goodDir, integrationsLayout.moduleEntry),
    `export default {
      name: "good",
      description: "Good module",
      requiredSecrets: [],
      tools: [{ name: "ping", description: "Ping", parameters: { type: "object", properties: {} }, execute: async () => ({ kind: "text", text: "ok" }) }],
    };\n`,
  );
  await writeFile(join(badDir, integrationsLayout.moduleEntry), "export default 42;\n");

  const tool = builtinTool(
    "validate_bot",
    undefined,
    mockValidateClient({ ok: false, issues: [{ file: "bot.json", message: "bad config" }] }),
    integrationsDir,
  );
  const result = await execute(tool, {});

  assertStructured(tool, result);
  assert.partialDeepStrictEqual(result.structuredContent, {
    valid: false,
    issues: [{ file: "bot.json", message: "bad config" }],
    modules: [
      { id: "bad", status: "failed" },
      { id: "good", status: "loaded", tools: ["good_ping"], secretIssues: [] },
    ],
  });
  assert.deepEqual(JSON.parse(textOf(result)), result.structuredContent);
});
