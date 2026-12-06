import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  createAgentSession,
  DefaultResourceLoader,
  defineTool,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { restoreToolsFromCodemode } from "./session.ts";

function makeCustomTool(name: string): ToolDefinition {
  return defineTool({
    name,
    label: name,
    description: `Test tool ${name}`,
    parameters: Type.Object({}),
    async execute() {
      return { content: [{ type: "text", text: "ok" }], details: {} };
    },
  });
}

async function withSession(
  setup: (sessionManager: SessionManager) => void,
  customTools: readonly ToolDefinition[],
  run: (
    session: Awaited<ReturnType<typeof createAgentSession>>["session"],
    sessionManager: SessionManager,
  ) => Promise<void>,
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "tetherbox-session-test-"));

  try {
    const settingsManager = SettingsManager.inMemory({ transport: "sse" });
    const resourceLoader = new DefaultResourceLoader({
      cwd: dir,
      agentDir: dir,
      settingsManager,
      noSkills: true,
    });

    await resourceLoader.reload();

    const modelRuntime = await ModelRuntime.create({
      authPath: join(dir, "auth.json"),
      modelsPath: join(dir, "models.json"),
    });
    const sessionManager = SessionManager.inMemory(dir);

    setup(sessionManager);

    const { session } = await createAgentSession({
      cwd: dir,
      agentDir: dir,
      modelRuntime,
      settingsManager,
      resourceLoader,
      sessionManager,
      customTools: [...customTools],
    });

    try {
      await session.bindExtensions({});
      await run(session, sessionManager);
    } finally {
      session.dispose();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("restoreToolsFromCodemode", () => {
  it("leaves a fresh session untouched without writing a migration entry", async () => {
    const customTools = [makeCustomTool("list_integrations"), makeCustomTool("validate_bot")];

    await withSession(
      () => undefined,
      customTools,
      async (session, sessionManager) => {
        const branchLengthBefore = sessionManager.getBranch().length;

        restoreToolsFromCodemode(session, customTools);

        const active = new Set(session.getActiveToolNames());

        assert.ok(active.has("list_integrations"));
        assert.ok(active.has("validate_bot"));
        assert.equal(sessionManager.getBranch().length, branchLengthBefore);
      },
    );
  });

  it("re-activates custom tools once on branches previously migrated to codemode", async () => {
    const customTools = [makeCustomTool("list_integrations"), makeCustomTool("validate_bot")];

    await withSession(
      (sessionManager) => {
        sessionManager.appendCustomEntry("tetherbox-codemode-on");
      },
      customTools,
      async (session, sessionManager) => {
        session.setActiveToolsByName(["read", "bash"]);

        restoreToolsFromCodemode(session, customTools);

        const active = new Set(session.getActiveToolNames());

        assert.ok(active.has("read"));
        assert.ok(active.has("bash"));
        assert.ok(active.has("list_integrations"));
        assert.ok(active.has("validate_bot"));
        assert.ok(!active.has("codemode"));
        assert.ok(
          sessionManager
            .getBranch()
            .some(
              (entry) =>
                entry.type === "custom" && entry.customType === "tetherbox-codemode-removed",
            ),
        );

        // Once migrated, subsequent calls leave tool changes alone.
        session.setActiveToolsByName(["read"]);
        restoreToolsFromCodemode(session, customTools);
        assert.deepEqual(session.getActiveToolNames(), ["read"]);
      },
    );
  });
});
