import { RpcError, type StarterHandlers } from "@tetherbox/core";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import type { SecretStores } from "../../../proxy/secret-proxy.ts";
import { checkConnection } from "../../../bots/connection-check.ts";
import { listStarterSummaries, requireStarter } from "../../../bots/starters.ts";

export function createStarterHandlers({
  agentRunner,
  secrets,
  oauth,
}: SecretStores & {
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
        stores: { secrets, oauth },
      });
    },
  };
}
