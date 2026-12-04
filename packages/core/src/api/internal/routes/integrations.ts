import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { botIdSchema } from "../../../ids.ts";
import {
  integrationIdSchema,
  integrationKindSchema,
  integrationRefSchema,
  installStarterInputSchema,
} from "../../../integration.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";

export const listIntegrationsArgsSchema = z.strictObject({});
export const installStarterArgsSchema = z.strictObject({
  starterId: integrationIdSchema,
  ...installStarterInputSchema.shape,
});
export const setIntegrationEnabledArgsSchema = z.strictObject({
  ref: integrationRefSchema,
  enabled: z.boolean(),
  botId: botIdSchema.optional(),
});
export const prepareSetupArgsSchema = z.strictObject({
  ref: integrationRefSchema,
});

const integrationSetupStatusSchema = z.object({
  ref: integrationRefSchema,
  needsSetup: z.boolean(),
});

type IntegrationSetupStatus = z.infer<typeof integrationSetupStatusSchema>;

export const integrationListSchema = z.object({
  installed: z.array(
    integrationSetupStatusSchema.extend({
      name: z.string(),
      description: z.string().optional(),
      enabled: z.boolean(),
    }),
  ),
  starters: z.array(
    z.object({
      id: z.string(),
      kind: z.union([integrationKindSchema, z.literal("mcp")]),
      name: z.string(),
      description: z.string().optional(),
      installed: z.boolean(),
      requiredConfigKeys: z.array(z.string()).optional(),
    }),
  ),
});

type IntegrationList = z.infer<typeof integrationListSchema>;

export interface AgentIntegrationHandlers {
  list(run: RunContext): Promise<IntegrationList>;
  install(
    run: RunContext,
    input: z.infer<typeof installStarterArgsSchema>,
  ): Promise<IntegrationSetupStatus>;
  setEnabled(
    run: RunContext,
    input: z.infer<typeof setIntegrationEnabledArgsSchema>,
  ): Promise<IntegrationSetupStatus>;
  prepareSetup(
    run: RunContext,
    input: z.infer<typeof prepareSetupArgsSchema>,
  ): Promise<IntegrationSetupStatus>;
}

export function createAgentIntegrationRoutes(handlers: AgentIntegrationHandlers) {
  return new Hono<InternalEnv>()
    .get("/rpc/integrations", async (c) => c.json(await handlers.list(c.get("run"))))
    .post("/rpc/integrations/install", zValidator("json", installStarterArgsSchema), async (c) =>
      c.json(await handlers.install(c.get("run"), c.req.valid("json"))),
    )
    .put(
      "/rpc/integrations/enabled",
      zValidator("json", setIntegrationEnabledArgsSchema),
      async (c) => c.json(await handlers.setEnabled(c.get("run"), c.req.valid("json"))),
    )
    .post("/rpc/integrations/setup", zValidator("json", prepareSetupArgsSchema), async (c) =>
      c.json(await handlers.prepareSetup(c.get("run"), c.req.valid("json"))),
    );
}
