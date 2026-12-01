import { RpcError, type StarterHandlers } from "@tetherbox/core";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import { checkConnection } from "../../../profiles/connection-check.ts";
import { listStarterSummaries, requireStarter } from "../../../profiles/starters.ts";

export function createStarterHandlers({
  agentRunner,
}: {
  agentRunner: AgentProcessRunner;
}): StarterHandlers {
  return {
    list: listStarterSummaries,
    checkConnection(starterId, input) {
      const starter = requireStarter(starterId);

      if (starter.kind === "mcp") {
        throw new RpcError(400, `"${starterId}" is an MCP server and has no connection check`);
      }

      return checkConnection({
        integration: starter,
        input,
        runner: agentRunner,
      });
    },
  };
}
