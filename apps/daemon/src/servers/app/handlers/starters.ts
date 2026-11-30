import { RpcError, type StarterHandlers } from "@tetherbox/core";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import { checkConnection } from "../../../profiles/connection-check.ts";
import type { Starters } from "../../../profiles/starters.ts";

export function createStarterHandlers({
  starters,
  agentRunner,
}: {
  starters: Starters;
  agentRunner: AgentProcessRunner;
}): StarterHandlers {
  return {
    list: () => starters.list(),
    checkConnection(starterId, input) {
      const starter = starters.get(starterId);

      if (starter.kind === "mcp") {
        throw new RpcError(400, `"${starterId}" is an MCP server and has no connection check`);
      }

      return checkConnection({
        integration: starter,
        input,
        runner: agentRunner,
        profileId: undefined,
      });
    },
  };
}
