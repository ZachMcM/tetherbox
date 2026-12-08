import type { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_MCP_ELICITATION_POLICY,
  entryNameSchema,
  mcpElicitationPolicySchema,
  type EntryName,
  type McpElicitationPolicy,
} from "@tetherbox/core";
import { z } from "zod";

const policyRowSchema = z.object({
  elicitation_policy: mcpElicitationPolicySchema,
});

const listRowSchema = z.object({
  server_name: entryNameSchema,
  elicitation_policy: mcpElicitationPolicySchema,
});

export class McpPolicyTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  get(serverName: EntryName): McpElicitationPolicy {
    const row = this.#db
      .prepare("SELECT elicitation_policy FROM mcp_server_policies WHERE server_name = ?")
      .get(serverName);

    if (row === undefined) {
      return DEFAULT_MCP_ELICITATION_POLICY;
    }

    const parsed = policyRowSchema.safeParse(row);

    return parsed.success ? parsed.data.elicitation_policy : DEFAULT_MCP_ELICITATION_POLICY;
  }

  list(): Map<EntryName, McpElicitationPolicy> {
    const rows = this.#db
      .prepare("SELECT server_name, elicitation_policy FROM mcp_server_policies")
      .all();
    const policies = new Map<EntryName, McpElicitationPolicy>();

    for (const raw of rows) {
      const parsed = listRowSchema.safeParse(raw);

      if (parsed.success) {
        policies.set(parsed.data.server_name, parsed.data.elicitation_policy);
      }
    }

    return policies;
  }

  set(serverName: EntryName, policy: McpElicitationPolicy): void {
    const now = new Date().toISOString();

    this.#db
      .prepare(
        `INSERT INTO mcp_server_policies (server_name, elicitation_policy, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (server_name) DO UPDATE SET
           elicitation_policy = excluded.elicitation_policy,
           updated_at = excluded.updated_at`,
      )
      .run(serverName, policy, now);
  }

  delete(serverName: EntryName): void {
    this.#db.prepare("DELETE FROM mcp_server_policies WHERE server_name = ?").run(serverName);
  }

  pruneMissing(activeServers: ReadonlySet<EntryName>): void {
    for (const serverName of this.list().keys()) {
      if (!activeServers.has(serverName)) {
        this.delete(serverName);
      }
    }
  }
}
