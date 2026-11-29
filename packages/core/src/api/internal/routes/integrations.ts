import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import {
  copyIntegrationInputSchema,
  disableIntegrationInputSchema,
  enableIntegrationInputSchema,
  type CopyIntegrationInput,
  type DisableIntegrationInput,
  type EnableIntegrationInput,
} from "../../../integration.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";
import type {
  CopiedIntegration,
  DisabledIntegration,
  EnableIntegrationResult,
  RunIntegrationSummary,
} from "../schemas.ts";

export interface RunIntegrationHandlers {
  list(run: RunContext): RunIntegrationSummary[];
  copy(run: RunContext, input: CopyIntegrationInput): Promise<CopiedIntegration>;
  enable(run: RunContext, input: EnableIntegrationInput): Promise<EnableIntegrationResult>;
  disable(run: RunContext, input: DisableIntegrationInput): Promise<DisabledIntegration>;
}

export function createRunIntegrationRoutes(handlers: RunIntegrationHandlers) {
  return new Hono<InternalEnv>()
    .get("/rpc/integrations", (c) => c.json({ integrations: handlers.list(c.get("run")) }))
    .post("/rpc/integrations/copy", zValidator("json", copyIntegrationInputSchema), async (c) =>
      c.json({ integration: await handlers.copy(c.get("run"), c.req.valid("json")) }),
    )
    .post("/rpc/integrations/enable", zValidator("json", enableIntegrationInputSchema), async (c) =>
      c.json(await handlers.enable(c.get("run"), c.req.valid("json"))),
    )
    .post(
      "/rpc/integrations/disable",
      zValidator("json", disableIntegrationInputSchema),
      async (c) =>
        c.json({ integration: await handlers.disable(c.get("run"), c.req.valid("json")) }),
    );
}
