import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  entryNameSchema,
  integrationKey,
  botIdSchema,
  mcpServerSchema,
  RpcError,
  runIdSchema,
  secretKeySchema,
  sessionIdSchema,
  type RunContext,
} from "@tetherbox/core";
import { AgentProcessRunner } from "../clis/agent-process.ts";
import { CliCatalog } from "../clis/cli-catalog.ts";
import { CliInstallJobs } from "../clis/install-jobs.ts";
import { CliStatusProbe } from "../clis/status.ts";
import { createOAuthStore } from "../credentials/oauth-store.ts";
import { createFileSecretStore } from "../credentials/secret-store.ts";
import { openDaemonDb } from "../db/database.ts";
import { DaemonEventBus } from "../events.ts";
import { createIntegrationHandlers } from "../servers/app/handlers/integrations.ts";
import { createAgentIntegrationHandlers } from "../servers/internal/handlers/integrations.ts";
import { IntegrationRegistry } from "./integrations.ts";
import { BotRegistry } from "./registry.ts";

const JEV_MANIFEST = {
  name: "Jev",
  secrets: [
    {
      kind: "fixed",
      key: "TYPESAFE_API_KEY",
      binding: {
        kind: "proxy",
        domains: ["api.typesafe.example"],
        inject: { kind: "bearer" },
      },
    },
  ],
};

async function writeJevModule(integrationsDir: string): Promise<void> {
  const modDir = join(integrationsDir, "modules", "jev");

  await mkdir(modDir, { recursive: true });
  await writeFile(join(modDir, "index.ts"), "export default {};\n");
  await writeFile(join(modDir, "integration.json"), JSON.stringify(JEV_MANIFEST, null, 2));
}

function isPendingConflict(error: unknown): boolean {
  assert.ok(error instanceof RpcError);
  assert.equal(error.status, 409);
  assert.match(error.message, /module\/jev is pending in another bot's active turn/);

  return true;
}

async function createTestHarness() {
  const root = await mkdtemp(join(tmpdir(), "tetherbox-setup-test-"));
  const dataDir = join(root, "data");
  const botsDir = join(root, "bots");
  const integrationsDir = join(root, "integrations");
  const botId = botIdSchema.parse("work");
  const otherBotId = botIdSchema.parse("personal");
  const botDir = join(botsDir, botId);
  const otherBotDir = join(botsDir, otherBotId);

  await mkdir(dataDir, { recursive: true });
  await mkdir(botDir, { recursive: true });
  await mkdir(otherBotDir, { recursive: true });
  await mkdir(integrationsDir, { recursive: true });

  const db = openDaemonDb(dataDir);

  db.bots.upsert(botId, { name: "Work" });
  db.bots.upsert(otherBotId, { name: "Personal" });

  const runner = new AgentProcessRunner(undefined);
  const registry = new BotRegistry(botsDir);

  await registry.loadAll();

  const integrations = await IntegrationRegistry.open({
    dir: integrationsDir,
    runner,
    table: db.botIntegrations,
  });

  await integrations.reload();

  const secrets = createFileSecretStore(join(dataDir, "secrets"));
  const oauth = createOAuthStore(dataDir, secrets);
  const cliStatus = new CliStatusProbe({ runner, clis: new CliCatalog(integrations) });
  const cliInstalls = new CliInstallJobs({
    runner,
    events: new DaemonEventBus(),
    clis: new CliCatalog(integrations),
  });
  const appIntegrationHandlers = createIntegrationHandlers({
    integrations,
    registry,
    botIntegrations: db.botIntegrations,
    mcpPolicies: db.mcpPolicies,
    agentRunner: runner,
    cliInstalls,
    secrets,
    oauth,
  });
  const integrationHandlers = createAgentIntegrationHandlers({
    integrations,
    registry,
    secrets,
    oauth,
    cliStatus,
  });
  const run: RunContext = {
    runId: runIdSchema.parse("00000000-0000-4000-8000-000000000001"),
    botId,
    sessionId: sessionIdSchema.parse("00000000-0000-4000-8000-000000000002"),
  };
  const otherRun: RunContext = {
    runId: runIdSchema.parse("00000000-0000-4000-8000-000000000003"),
    botId: otherBotId,
    sessionId: sessionIdSchema.parse("00000000-0000-4000-8000-000000000004"),
  };

  return {
    botId,
    otherBotId,
    botDir,
    integrationsDir,
    db,
    integrations,
    secrets,
    appIntegrationHandlers,
    integrationHandlers,
    run,
    otherRun,
    async cleanup() {
      db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test("prepareSetup exposes a newly written module during concurrent turns and scopes it to the requesting bot", async () => {
  const harness = await createTestHarness();

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.botId);
    await harness.integrations.beginTurn(harness.otherRun.runId, harness.otherBotId);

    await writeJevModule(harness.integrationsDir);

    const before = await harness.integrations.reload();

    assert.equal(
      before.integrations.some((entry) => entry.kind === "module" && entry.id === "jev"),
      false,
    );

    const status = await harness.integrationHandlers.prepareSetup(harness.run, {
      ref: { kind: "module", id: "jev" },
    });

    assert.deepEqual(status, { ref: { kind: "module", id: "jev" }, needsSetup: true });

    const after = await harness.integrations.reload();
    const jev = after.integrations.find((entry) => entry.kind === "module" && entry.id === "jev");

    assert.ok(jev !== undefined);
    assert.equal(jev.name, "Jev");
    assert.equal(jev.secrets.length, 1);
    assert.equal(jev.secrets[0]?.key, "TYPESAFE_API_KEY");

    assert.deepEqual(harness.db.botIntegrations.enabledBots("module/jev"), [harness.botId]);

    await assert.rejects(
      () =>
        harness.integrationHandlers.prepareSetup(harness.otherRun, {
          ref: { kind: "module", id: "jev" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 400);
        assert.match(error.message, /disabled in this bot/);
        assert.match(error.message, /set_integration_enabled/);

        return true;
      },
    );

    await harness.integrations.finishTurn(harness.run.runId, harness.botId);
    const finished = await harness.integrations.finishTurn(
      harness.otherRun.runId,
      harness.otherBotId,
    );

    assert.equal(
      finished.integrations.some((entry) => entry.kind === "module" && entry.id === "jev"),
      true,
    );
  } finally {
    await harness.cleanup();
  }
});

test("setEnabled claims a module written earlier in the same turn", async () => {
  const harness = await createTestHarness();
  const ref = { kind: "module" as const, id: entryNameSchema.parse("jev") };

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.botId);
    await writeJevModule(harness.integrationsDir);

    const status = await harness.integrationHandlers.setEnabled(harness.run, {
      ref,
      enabled: true,
      botId: harness.otherBotId,
    });

    assert.deepEqual(status, { ref, needsSetup: true });
    assert.deepEqual(harness.db.botIntegrations.enabledBots("module/jev"), [
      harness.otherBotId,
      harness.botId,
    ]);
    assert.equal(
      harness.integrations.current().integrations.some((entry) => entry.id === "jev"),
      true,
    );
  } finally {
    await harness.cleanup();
  }
});

test("setEnabled rejects claims on a module pending in another bot's turn", async () => {
  const harness = await createTestHarness();
  const ref = { kind: "module" as const, id: entryNameSchema.parse("jev") };

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.botId);
    await writeJevModule(harness.integrationsDir);
    await harness.integrations.reload();
    await harness.integrations.beginTurn(harness.otherRun.runId, harness.otherBotId);

    await assert.rejects(
      () => harness.integrationHandlers.setEnabled(harness.otherRun, { ref, enabled: true }),
      isPendingConflict,
    );
    await assert.rejects(
      () => harness.integrations.setEnabled(ref, harness.otherBotId, true),
      isPendingConflict,
    );
    assert.deepEqual(harness.db.botIntegrations.enabledBots("module/jev"), []);
  } finally {
    await harness.cleanup();
  }
});

test("prepareSetup handles MCP servers and rejects cross-bot claims on pending origins", async () => {
  const harness = await createTestHarness();

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.botId);

    const mcpDir = join(harness.integrationsDir, "mcp");

    await mkdir(mcpDir, { recursive: true });
    await writeFile(
      join(mcpDir, "custom-mcp.json"),
      JSON.stringify({ url: "https://mcp.example.com/mcp", auth: { kind: "api-key" } }),
    );

    await harness.integrations.reload();
    await harness.integrations.beginTurn(harness.otherRun.runId, harness.otherBotId);

    const mcpRef = { kind: "mcp" as const, name: entryNameSchema.parse("custom-mcp") };

    await assert.rejects(
      () => harness.integrationHandlers.prepareSetup(harness.otherRun, { ref: mcpRef }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 409);
        assert.match(error.message, /another bot/);

        return true;
      },
    );

    const status = await harness.integrationHandlers.prepareSetup(harness.run, { ref: mcpRef });

    assert.deepEqual(status, { ref: mcpRef, needsSetup: true });
    assert.deepEqual(harness.db.botIntegrations.enabledBots(integrationKey(mcpRef)), [
      harness.botId,
    ]);
  } finally {
    await harness.cleanup();
  }
});

test("prepareSetup flags modules written in the bot directory", async () => {
  const harness = await createTestHarness();

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.botId);

    const wrongDir = join(harness.botDir, "modules", "jev");

    await mkdir(wrongDir, { recursive: true });
    await writeFile(join(wrongDir, "index.ts"), "export default {};\n");
    await writeFile(join(wrongDir, "integration.json"), JSON.stringify(JEV_MANIFEST, null, 2));

    await assert.rejects(
      () =>
        harness.integrationHandlers.prepareSetup(harness.run, {
          ref: { kind: "module", id: "jev" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 400);
        assert.match(error.message, /bot directory/);
        assert.ok(error.message.includes(harness.integrationsDir));

        return true;
      },
    );
  } finally {
    await harness.cleanup();
  }
});

test("prepareSetup reports manifest errors, uninstalled starters, and missing integrations", async () => {
  const harness = await createTestHarness();

  try {
    const brokenDir = join(harness.integrationsDir, "modules", "broken");

    await mkdir(brokenDir, { recursive: true });
    await writeFile(join(brokenDir, "integration.json"), JSON.stringify({ id: "broken" }));

    await assert.rejects(
      () =>
        harness.integrationHandlers.prepareSetup(harness.run, {
          ref: { kind: "module", id: "broken" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 400);
        assert.match(error.message, /manifest errors/);

        return true;
      },
    );

    await assert.rejects(
      () =>
        harness.integrationHandlers.prepareSetup(harness.run, {
          ref: { kind: "skill", id: "rex" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 400);
        assert.match(error.message, /install_starter/);

        return true;
      },
    );

    await assert.rejects(
      () =>
        harness.integrationHandlers.prepareSetup(harness.run, {
          ref: { kind: "module", id: "nonexistent" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 404);
        assert.match(error.message, /No integration module\/nonexistent/);

        return true;
      },
    );
  } finally {
    await harness.cleanup();
  }
});

test("recordModuleIssues tracks, clears, and scopes runtime module issues", async () => {
  const harness = await createTestHarness();

  try {
    await writeJevModule(harness.integrationsDir);
    await harness.integrations.reload();

    harness.integrations.recordModuleIssues(
      ["jev", "uninstalled"],
      [
        { kind: "load_error", moduleId: "jev", error: "SyntaxError: Unexpected token" },
        { kind: "load_error", moduleId: "uninstalled", error: "Should be ignored" },
      ],
    );

    assert.deepEqual(harness.integrations.moduleIssues(), [
      { kind: "load_error", moduleId: "jev", error: "SyntaxError: Unexpected token" },
    ]);

    harness.integrations.recordModuleIssues(["jev"], []);
    assert.deepEqual(harness.integrations.moduleIssues(), []);
  } finally {
    await harness.cleanup();
  }
});

test("app integrations handler includes runtime module issues and drops resolved missing secrets", async () => {
  const harness = await createTestHarness();

  try {
    await writeJevModule(harness.integrationsDir);
    await harness.integrations.reload();

    const secretKey = secretKeySchema.parse("TYPESAFE_API_KEY");

    harness.integrations.recordModuleIssues(
      ["jev"],
      [
        { kind: "load_error", moduleId: "jev", error: "SyntaxError: Unexpected token" },
        { kind: "missing_secrets", moduleId: "jev", missingSecrets: [secretKey] },
      ],
    );

    const beforeSecret = await harness.appIntegrationHandlers.list();
    const expectedFile = join(harness.integrationsDir, "modules", "jev", "index.ts");

    assert.deepEqual(beforeSecret.issues, [
      { file: expectedFile, message: "SyntaxError: Unexpected token" },
      { file: expectedFile, message: "missing required secrets: TYPESAFE_API_KEY" },
    ]);

    await harness.secrets.set(secretKey, {
      value: "real-value",
      binding: {
        kind: "proxy",
        domains: ["api.typesafe.example"],
        inject: { kind: "bearer" },
      },
    });

    const afterSecret = await harness.appIntegrationHandlers.list();

    assert.deepEqual(afterSecret.issues, [
      { file: expectedFile, message: "SyntaxError: Unexpected token" },
    ]);

    const undeclaredKey = secretKeySchema.parse("OTHER_BOT_SECRET");

    await harness.secrets.set(undeclaredKey, {
      value: "other-value",
      binding: {
        kind: "proxy",
        domains: ["api.other.example"],
        inject: { kind: "bearer" },
      },
    });
    harness.integrations.recordModuleIssues(
      ["jev"],
      [{ kind: "missing_secrets", moduleId: "jev", missingSecrets: [undeclaredKey] }],
    );

    const withUndeclared = await harness.appIntegrationHandlers.list();

    assert.deepEqual(withUndeclared.issues, [
      { file: expectedFile, message: "missing required secrets: OTHER_BOT_SECRET" },
    ]);
  } finally {
    await harness.cleanup();
  }
});

test("MCP elicitation policy updates through app handlers and clears when server is removed", async () => {
  const harness = await createTestHarness();
  const gmail = entryNameSchema.parse("gmail");
  const missing = entryNameSchema.parse("missing");
  const server = mcpServerSchema.parse({
    url: "https://gmailmcp.googleapis.com/mcp/v1",
  });

  try {
    const saved = await harness.appIntegrationHandlers.saveMcp(gmail, server);
    const initial = saved.integrations.find((item) => item.kind === "mcp" && item.name === gmail);

    assert.equal(initial?.kind, "mcp");
    assert.equal(initial.elicitationPolicy, "ask");

    const updated = await harness.appIntegrationHandlers.setMcpElicitationPolicy(
      gmail,
      "always_allow",
    );
    const afterUpdate = updated.integrations.find(
      (item) => item.kind === "mcp" && item.name === gmail,
    );

    assert.equal(afterUpdate?.kind, "mcp");
    assert.equal(afterUpdate.elicitationPolicy, "always_allow");

    await assert.rejects(
      () => harness.appIntegrationHandlers.setMcpElicitationPolicy(missing, "always_allow"),
      (error: unknown) => error instanceof RpcError && error.status === 404,
    );

    const repointed = await harness.appIntegrationHandlers.saveMcp(
      gmail,
      mcpServerSchema.parse({
        url: "https://other.example.com/mcp",
      }),
    );
    const afterRepoint = repointed.integrations.find(
      (item) => item.kind === "mcp" && item.name === gmail,
    );

    assert.equal(afterRepoint?.kind, "mcp");
    assert.equal(afterRepoint.elicitationPolicy, "ask");

    await harness.appIntegrationHandlers.setMcpElicitationPolicy(gmail, "always_allow");
    await harness.appIntegrationHandlers.remove({ kind: "mcp", name: gmail });
    const readded = await harness.appIntegrationHandlers.saveMcp(gmail, server);
    const afterReadd = readded.integrations.find(
      (item) => item.kind === "mcp" && item.name === gmail,
    );

    assert.equal(afterReadd?.kind, "mcp");
    assert.equal(afterReadd.elicitationPolicy, "ask");
  } finally {
    await harness.cleanup();
  }
});
