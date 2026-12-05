import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  mcpElicitationCreateInputSchema,
  type McpElicitationCreateInput,
  type McpElicitationResponse,
} from "../../../mcp-elicitation.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";

export interface ElicitationHandlers {
  request(
    run: RunContext,
    input: McpElicitationCreateInput,
    signal: AbortSignal,
  ): Promise<McpElicitationResponse>;
}

export function createElicitationRoutes(handlers: ElicitationHandlers) {
  return new Hono<InternalEnv>().post(
    "/rpc/elicitations",
    zValidator("json", mcpElicitationCreateInputSchema),
    async (c) =>
      c.json(await handlers.request(c.get("run"), c.req.valid("json"), c.req.raw.signal), 200),
  );
}
