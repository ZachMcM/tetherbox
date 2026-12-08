import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { entryNameSchema } from "@tetherbox/core";
import { openDaemonDb } from "./database.ts";

describe("McpPolicyTable", () => {
  it("defaults to ask, persists updates across reopen, and resets on delete", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "tetherbox-mcp-policies-"));
    const gmail = entryNameSchema.parse("gmail");
    const gdrive = entryNameSchema.parse("gdrive");

    try {
      const db = openDaemonDb(dataDir);

      assert.equal(db.mcpPolicies.get(gmail), "ask");
      assert.equal(db.mcpPolicies.list().size, 0);

      db.mcpPolicies.set(gmail, "always_allow");
      assert.equal(db.mcpPolicies.get(gmail), "always_allow");
      assert.equal(db.mcpPolicies.get(gdrive), "ask");
      assert.deepEqual([...db.mcpPolicies.list().entries()], [[gmail, "always_allow"]]);

      db.close();

      const reopened = openDaemonDb(dataDir);

      assert.equal(reopened.mcpPolicies.get(gmail), "always_allow");
      reopened.mcpPolicies.set(gdrive, "always_allow");
      reopened.mcpPolicies.pruneMissing(new Set([gmail]));
      assert.equal(reopened.mcpPolicies.get(gmail), "always_allow");
      assert.equal(reopened.mcpPolicies.get(gdrive), "ask");

      reopened.mcpPolicies.delete(gmail);
      assert.equal(reopened.mcpPolicies.get(gmail), "ask");
      reopened.close();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
