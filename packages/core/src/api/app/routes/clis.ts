import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { CliAuthFlowState, CliInstallJobState } from "../../../cli.ts";
import { integrationIdParam } from "../../params.ts";
import { cliAuthRespondInputSchema, type IntegrationCliStatusEntry } from "../schemas.ts";

export interface CliHandlers {
  listStatuses(): Promise<IntegrationCliStatusEntry[]>;
  startInstall(integrationId: string): CliInstallJobState | Promise<CliInstallJobState>;
  getInstallJob(jobId: string): CliInstallJobState;
  startAuth(integrationId: string): Promise<CliAuthFlowState>;
  getAuthFlow(flowId: string): CliAuthFlowState;
  respondAuthFlow(flowId: string, value: string): CliAuthFlowState;
  cancelAuthFlow(flowId: string): { cancelled: boolean };
}

export function createCliRoutes(handlers: CliHandlers) {
  return new Hono()
    .get("/clis/status", async (c) => c.json({ clis: await handlers.listStatuses() }, 200))
    .post("/clis/:integrationId/install", zValidator("param", integrationIdParam), async (c) =>
      c.json({ job: await handlers.startInstall(c.req.valid("param").integrationId) }, 200),
    )
    .get("/clis/installs/:jobId", (c) =>
      c.json({ job: handlers.getInstallJob(c.req.param("jobId")) }, 200),
    )
    .post("/clis/:integrationId/auth/start", zValidator("param", integrationIdParam), async (c) => {
      const { integrationId } = c.req.valid("param");

      return c.json({ flow: await handlers.startAuth(integrationId) }, 200);
    })
    .get("/clis/auth/flows/:flowId", (c) =>
      c.json({ flow: handlers.getAuthFlow(c.req.param("flowId")) }, 200),
    )
    .post("/clis/auth/flows/:flowId/respond", zValidator("json", cliAuthRespondInputSchema), (c) =>
      c.json(
        { flow: handlers.respondAuthFlow(c.req.param("flowId"), c.req.valid("json").value) },
        200,
      ),
    )
    .post("/clis/auth/flows/:flowId/cancel", (c) =>
      c.json(handlers.cancelAuthFlow(c.req.param("flowId")), 200),
    );
}
