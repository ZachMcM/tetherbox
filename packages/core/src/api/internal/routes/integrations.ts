import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { profileIdSchema } from "../../../ids.ts";
import {
  integrationIdSchema,
  integrationRefSchema,
  installStarterInputSchema,
  type IntegrationRef,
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
  profileId: profileIdSchema.optional(),
});
export const prepareSetupArgsSchema = z.strictObject({
  ref: integrationRefSchema,
});

interface IntegrationSetupStatus {
  ref: IntegrationRef;
  needsSetup: boolean;
}

interface IntegrationList {
  installed: (IntegrationSetupStatus & {
    name: string;
    description?: string;
    enabled: boolean;
  })[];
  starters: {
    id: string;
    kind: IntegrationRef["kind"];
    name: string;
    description?: string;
    installed: boolean;
    requiredConfigKeys?: string[];
  }[];
}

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
