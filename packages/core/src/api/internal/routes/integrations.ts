import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { addIntegrationInputSchema, type AddIntegrationInput } from "../../../integration.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";
import type { AddedIntegration, RunIntegrationSummary } from "../schemas.ts";

export interface IntegrationCopyHandlers {
  list(run: RunContext): RunIntegrationSummary[];
  add(run: RunContext, input: AddIntegrationInput): Promise<AddedIntegration>;
}

export function createIntegrationCopyRoutes(handlers: IntegrationCopyHandlers) {
  return new Hono<InternalEnv>()
    .get("/rpc/integrations", (c) => c.json({ integrations: handlers.list(c.get("run")) }))
    .post("/rpc/integrations", zValidator("json", addIntegrationInputSchema), async (c) =>
      c.json({ integration: await handlers.add(c.get("run"), c.req.valid("json")) }),
    );
}
