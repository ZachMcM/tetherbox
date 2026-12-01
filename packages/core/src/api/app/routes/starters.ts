import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { starterIdParam } from "../../params.ts";
import {
  integrationConfigInputSchema,
  type IntegrationConfigInput,
  type IntegrationConnectionCheckResult,
  type StarterSummary,
} from "../schemas.ts";

export interface StarterHandlers {
  list(): StarterSummary[];
  checkConnection(
    starterId: string,
    input: IntegrationConfigInput,
  ): Promise<IntegrationConnectionCheckResult>;
}

export function createStarterRoutes(handlers: StarterHandlers) {
  return new Hono()
    .get("/starters", (c) => c.json({ starters: handlers.list() }, 200))
    .post(
      "/starters/:starterId/check",
      zValidator("param", starterIdParam),
      zValidator("json", integrationConfigInputSchema),
      async (c) =>
        c.json(
          await handlers.checkConnection(c.req.valid("param").starterId, c.req.valid("json")),
          200,
        ),
    );
}
