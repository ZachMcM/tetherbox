import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validateModules } from "./modules.ts";

const MANIFEST = {
  name: "Example",
  secrets: [
    {
      kind: "fixed",
      key: "EXAMPLE_API_KEY",
      binding: { kind: "proxy", domains: ["api.example.com"], inject: { kind: "bearer" } },
    },
  ],
};

function moduleSource({
  toolName = "list_items",
  requiredSecrets = ["EXAMPLE_API_KEY"],
}: { toolName?: string; requiredSecrets?: string[] } = {}): string {
  return `import type { TetherboxModule } from "@tetherbox/core";

const tool: { name: string } = { name: ${JSON.stringify(toolName)} };

export default {
  name: "example",
  description: "Example module.",
  requiredSecrets: ${JSON.stringify(requiredSecrets)},
  tools: [
    {
      ...tool,
      description: "List items.",
      parameters: { type: "object", properties: {} },
      async execute() {
        return { kind: "text", text: "ok" };
      },
    },
  ],
} satisfies TetherboxModule;
`;
}

async function withIntegrationsDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "tetherbox-modules-"));

  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function writeModule(
  integrationsDir: string,
  id: string,
  source: string,
  manifest: unknown = MANIFEST,
): Promise<void> {
  const dir = join(integrationsDir, "modules", id);

  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "index.ts"), source);
  await writeFile(join(dir, "integration.json"), JSON.stringify(manifest));
}

test("validateModules reports registered tool names", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(dir, "example", moduleSource());

    assert.deepEqual(await validateModules(dir), [
      { id: "example", status: "loaded", tools: ["example_list_items"], secretIssues: [] },
    ]);
  });
});

test("validateModules returns nothing without a modules directory", async () => {
  await withIntegrationsDir(async (dir) => {
    assert.deepEqual(await validateModules(dir), []);
  });
});

test("validateModules picks up edits made after an earlier import", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(dir, "example", moduleSource());
    await validateModules(dir);
    await writeModule(dir, "example", moduleSource({ toolName: "get_item" }));

    const [result] = await validateModules(dir);

    assert.equal(result?.status, "loaded");
    assert.deepEqual(result.tools, ["example_get_item"]);
  });
});

test("validateModules reports import errors", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(dir, "broken", "export default {");
    await mkdir(join(dir, "modules", "empty"));

    const results = await validateModules(dir);

    assert.deepEqual(
      results.map((result) => [result.id, result.status]),
      [
        ["broken", "failed"],
        ["empty", "failed"],
      ],
    );
  });
});

test("validateModules reports a default export with the wrong shape", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(dir, "example", 'export default { name: "example" };');

    const [result] = await validateModules(dir);

    assert.equal(result?.status, "failed");
    assert.match(result.error, /not a TetherboxModule/);
    assert.match(result.error, /tools/);
  });
});

test("validateModules reports requiredSecrets that differ from the manifest secrets", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(dir, "example", moduleSource({ requiredSecrets: ["OTHER_API_KEY"] }));

    const [result] = await validateModules(dir);

    assert.equal(result?.status, "loaded");
    assert.equal(result.secretIssues.length, 2);
    assert.match(result.secretIssues[0] ?? "", /OTHER_API_KEY/);
    assert.match(result.secretIssues[1] ?? "", /EXAMPLE_API_KEY/);
  });
});

test("validateModules skips the secrets check when the manifest is invalid", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(dir, "example", moduleSource(), { secrets: "nope" });

    const [result] = await validateModules(dir);

    assert.equal(result?.status, "loaded");
    assert.deepEqual(result.secretIssues, []);
  });
});
