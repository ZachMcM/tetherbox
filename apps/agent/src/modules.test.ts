import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { botIdSchema, secretKeySchema, sessionIdSchema } from "@tetherbox/core";
import { loadModules, validateModules } from "./modules.ts";
import { loadSystemPromptAppendix } from "./prompt.ts";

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

export default {
  name: "example",
  description: "Example module.",
  requiredSecrets: ${JSON.stringify(requiredSecrets)},
  tools: [
    {
      name: ${JSON.stringify(toolName)},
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

const baseModuleCtx = (presentSecrets: ReadonlySet<string>) => ({
  botId: botIdSchema.parse("work"),
  fetchWithSecret: () => Promise.reject(new Error("unused")),
  hasSecret: async (key: string) => presentSecrets.has(key),
});

test("loadModules reports missing requiredSecrets and still registers tools", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(
      dir,
      "example",
      moduleSource({ requiredSecrets: ["EXAMPLE_API_KEY", "EXTRA_SECRET"] }),
    );

    const missing = await loadModules(
      { integrationsDir: dir, enabledIntegrations: [{ kind: "module", id: "example" }] },
      baseModuleCtx(new Set(["EXAMPLE_API_KEY"])),
      {},
    );

    assert.equal(missing.tools.length, 1);
    assert.deepEqual(missing.issues, [
      { kind: "missing_secrets", moduleId: "example", missingSecrets: ["EXTRA_SECRET"] },
    ]);

    const complete = await loadModules(
      { integrationsDir: dir, enabledIntegrations: [{ kind: "module", id: "example" }] },
      baseModuleCtx(new Set(["EXAMPLE_API_KEY", "EXTRA_SECRET"])),
      {},
    );

    assert.equal(complete.tools.length, 1);
    assert.deepEqual(complete.issues, []);
  });
});

test("loadModules surfaces module load errors without blocking other modules", async () => {
  await withIntegrationsDir(async (dir) => {
    await writeModule(dir, "broken", "export default {");
    await writeModule(dir, "example", moduleSource());

    const loaded = await loadModules(
      {
        integrationsDir: dir,
        enabledIntegrations: [
          { kind: "module", id: "broken" },
          { kind: "module", id: "example" },
        ],
      },
      baseModuleCtx(new Set(["EXAMPLE_API_KEY"])),
      {},
    );

    assert.deepEqual(
      loaded.tools.map((tool) => tool.name),
      ["example_list_items"],
    );
    assert.equal(loaded.issues.length, 1);
    assert.equal(loaded.issues[0]?.kind, "load_error");
    assert.equal(loaded.issues[0]?.moduleId, "broken");
    assert.ok(loaded.issues[0]?.error.length > 0);
  });
});

test("loadSystemPromptAppendix includes module load errors and missing secrets", async () => {
  await withIntegrationsDir(async (dir) => {
    const sections = await loadSystemPromptAppendix(
      {
        botName: "Work",
        botDescription: "",
        botDir: dir,
        integrationsDir: dir,
        enabledIntegrations: [
          { kind: "module", id: "broken" },
          { kind: "module", id: "example" },
        ],
        sessionId: sessionIdSchema.parse("11111111-1111-4111-8111-111111111111"),
        sessionFile: join(dir, "session.jsonl"),
        timezone: "UTC",
        surface: { kind: "app" },
      },
      {},
      [
        { kind: "load_error", moduleId: "broken", error: "SyntaxError: Unexpected end of input" },
        {
          kind: "missing_secrets",
          moduleId: "example",
          missingSecrets: [secretKeySchema.parse("EXAMPLE_API_KEY")],
        },
      ],
    );

    const integrationsSection = sections.find((section) => section.startsWith("# Integrations"));

    assert.ok(integrationsSection !== undefined);
    assert.match(integrationsSection, /## Module issues/);
    assert.match(integrationsSection, /module\/broken failed to load: SyntaxError/);
    assert.match(
      integrationsSection,
      /module\/example is missing required secrets: EXAMPLE_API_KEY/,
    );
    assert.match(integrationsSection, /request_setup/);
  });
});
