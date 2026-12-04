import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  entryNameSchema,
  integrationKey,
  profileIdSchema,
  RpcError,
  runIdSchema,
  sessionIdSchema,
  type RunContext,
} from "@tetherbox/core";
import { AgentProcessRunner } from "../clis/agent-process.ts";
import { CliCatalog } from "../clis/cli-catalog.ts";
import { CliStatusProbe } from "../clis/status.ts";
import { createOAuthStore } from "../credentials/oauth-store.ts";
import { createFileSecretStore } from "../credentials/secret-store.ts";
import { openDaemonDb } from "../db/database.ts";
import { createAgentIntegrationHandlers } from "../servers/internal/handlers/integrations.ts";
import { IntegrationRegistry } from "./integrations.ts";
import { ProfileRegistry } from "./registry.ts";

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

async function createTestHarness() {
  const root = await mkdtemp(join(tmpdir(), "tetherbox-setup-test-"));
  const dataDir = join(root, "data");
  const profilesDir = join(root, "profiles");
  const integrationsDir = join(root, "integrations");
  const profileId = profileIdSchema.parse("work");
  const otherProfileId = profileIdSchema.parse("personal");
  const profileDir = join(profilesDir, profileId);
  const otherProfileDir = join(profilesDir, otherProfileId);

  await mkdir(dataDir, { recursive: true });
  await mkdir(profileDir, { recursive: true });
  await mkdir(otherProfileDir, { recursive: true });
  await mkdir(integrationsDir, { recursive: true });

  const db = openDaemonDb(dataDir);

  db.profiles.upsert(profileId, { name: "Work" });
  db.profiles.upsert(otherProfileId, { name: "Personal" });

  const runner = new AgentProcessRunner(undefined);
  const registry = new ProfileRegistry(profilesDir);

  await registry.loadAll();

  const integrations = await IntegrationRegistry.open({
    dir: integrationsDir,
    runner,
    table: db.profileIntegrations,
  });

  await integrations.reload();

  const secrets = createFileSecretStore(join(dataDir, "secrets"));
  const oauth = createOAuthStore(dataDir, secrets);
  const cliStatus = new CliStatusProbe({ runner, clis: new CliCatalog(integrations) });
  const integrationHandlers = createAgentIntegrationHandlers({
    integrations,
    registry,
    secrets,
    oauth,
    cliStatus,
  });
  const run: RunContext = {
    runId: runIdSchema.parse("00000000-0000-4000-8000-000000000001"),
    profileId,
    sessionId: sessionIdSchema.parse("00000000-0000-4000-8000-000000000002"),
  };
  const otherRun: RunContext = {
    runId: runIdSchema.parse("00000000-0000-4000-8000-000000000003"),
    profileId: otherProfileId,
    sessionId: sessionIdSchema.parse("00000000-0000-4000-8000-000000000004"),
  };

  return {
    profileId,
    otherProfileId,
    profileDir,
    integrationsDir,
    db,
    integrations,
    integrationHandlers,
    run,
    otherRun,
    async cleanup() {
      db.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test("prepareSetup exposes a newly written module during concurrent turns and scopes it to the requesting profile", async () => {
  const harness = await createTestHarness();

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.profileId);
    await harness.integrations.beginTurn(harness.otherRun.runId, harness.otherProfileId);

    const modDir = join(harness.integrationsDir, "modules", "jev");

    await mkdir(modDir, { recursive: true });
    await writeFile(join(modDir, "index.ts"), "export default {};\n");
    await writeFile(join(modDir, "integration.json"), JSON.stringify(JEV_MANIFEST, null, 2));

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

    assert.deepEqual(harness.db.profileIntegrations.enabledProfiles("module/jev"), [
      harness.profileId,
    ]);

    await assert.rejects(
      () =>
        harness.integrationHandlers.prepareSetup(harness.otherRun, {
          ref: { kind: "module", id: "jev" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 400);
        assert.match(error.message, /disabled in this profile/);
        assert.match(error.message, /set_integration_enabled/);

        return true;
      },
    );

    await harness.integrations.finishTurn(harness.run.runId, harness.profileId);
    const finished = await harness.integrations.finishTurn(
      harness.otherRun.runId,
      harness.otherProfileId,
    );

    assert.equal(
      finished.integrations.some((entry) => entry.kind === "module" && entry.id === "jev"),
      true,
    );
  } finally {
    await harness.cleanup();
  }
});

test("prepareSetup handles MCP servers and rejects cross-profile claims on pending origins", async () => {
  const harness = await createTestHarness();

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.profileId);

    const mcpDir = join(harness.integrationsDir, "mcp");

    await mkdir(mcpDir, { recursive: true });
    await writeFile(
      join(mcpDir, "custom-mcp.json"),
      JSON.stringify({ url: "https://mcp.example.com/mcp", auth: { kind: "api-key" } }),
    );

    await harness.integrations.reload();
    await harness.integrations.beginTurn(harness.otherRun.runId, harness.otherProfileId);

    const mcpRef = { kind: "mcp" as const, name: entryNameSchema.parse("custom-mcp") };

    await assert.rejects(
      () => harness.integrationHandlers.prepareSetup(harness.otherRun, { ref: mcpRef }),
      (error: unknown) => {
        assert.ok(error instanceof RpcError);
        assert.equal(error.status, 409);
        assert.match(error.message, /another profile/);

        return true;
      },
    );

    const status = await harness.integrationHandlers.prepareSetup(harness.run, { ref: mcpRef });

    assert.deepEqual(status, { ref: mcpRef, needsSetup: true });
    assert.deepEqual(harness.db.profileIntegrations.enabledProfiles(integrationKey(mcpRef)), [
      harness.profileId,
    ]);
  } finally {
    await harness.cleanup();
  }
});

test("prepareSetup flags modules written in the profile directory", async () => {
  const harness = await createTestHarness();

  try {
    await harness.integrations.beginTurn(harness.run.runId, harness.profileId);

    const wrongDir = join(harness.profileDir, "modules", "jev");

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
        assert.match(error.message, /profile directory/);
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
          ref: { kind: "skill", id: "gh" },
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
