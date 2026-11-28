import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { integrationIdParam } from "../../params.ts";
import {
  checkIntegrationConnectionInputSchema,
  type CheckIntegrationConnectionInput,
  type IntegrationConnectionCheckResult,
  type IntegrationSummary,
} from "../schemas.ts";

export interface IntegrationHandlers {
  list(): IntegrationSummary[];
  checkConnection(
    integrationId: string,
    input: CheckIntegrationConnectionInput,
  ): Promise<IntegrationConnectionCheckResult>;
  removeFromLibrary(integrationId: string): Promise<void>;
}

export function createIntegrationRoutes(handlers: IntegrationHandlers) {
  return new Hono()
    .get("/integrations", (c) => c.json({ integrations: handlers.list() }, 200))
    .post(
      "/integrations/:integrationId/check",
      zValidator("param", integrationIdParam),
      zValidator("json", checkIntegrationConnectionInputSchema),
      async (c) =>
        c.json(
          await handlers.checkConnection(c.req.valid("param").integrationId, c.req.valid("json")),
          200,
        ),
    )
    .delete("/integrations/:integrationId", zValidator("param", integrationIdParam), async (c) => {
      await handlers.removeFromLibrary(c.req.valid("param").integrationId);

      return c.body(null, 204);
    });
}
