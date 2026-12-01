import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { entryNameSchema, profileIdSchema, type EntryName, type ProfileId } from "../../../ids.ts";
import {
  integrationIdSchema,
  integrationKindSchema,
  installStarterInputSchema,
  type IntegrationRef,
  type FileIntegrationRef,
  type InstallStarterInput,
} from "../../../integration.ts";
import { mcpServerSchema, type McpServer } from "../../../mcp.ts";
import { entryNameParam, starterIdParam } from "../../params.ts";
import {
  checkIntegrationConnectionInputSchema,
  type CheckIntegrationConnectionInput,
  type IntegrationConnectionCheckResult,
  type IntegrationsResponse,
} from "../schemas.ts";

const skillOrModuleParam = z.object({ kind: integrationKindSchema, name: integrationIdSchema });
const mcpParam = z.object({ kind: z.literal("mcp"), name: entryNameSchema });
const refParam = z.discriminatedUnion("kind", [skillOrModuleParam, mcpParam]);
const enablementParam = z.discriminatedUnion("kind", [
  skillOrModuleParam.extend({ profileId: profileIdSchema }),
  mcpParam.extend({ profileId: profileIdSchema }),
]);
const enablementInput = z.object({ enabled: z.boolean() });

function toRef(param: z.infer<typeof refParam>): IntegrationRef {
  return param.kind === "mcp"
    ? { kind: param.kind, name: param.name }
    : { kind: param.kind, id: param.name };
}

export interface IntegrationHandlers {
  list(): Promise<IntegrationsResponse>;
  install(starterId: string, input: InstallStarterInput): Promise<IntegrationsResponse>;
  saveMcp(name: EntryName, server: McpServer): Promise<IntegrationsResponse>;
  remove(ref: IntegrationRef): Promise<IntegrationsResponse>;
  saveConfig(
    ref: FileIntegrationRef,
    input: CheckIntegrationConnectionInput,
  ): Promise<IntegrationsResponse>;
  check(
    ref: FileIntegrationRef,
    input: CheckIntegrationConnectionInput,
  ): Promise<IntegrationConnectionCheckResult>;
  setEnabled(
    ref: IntegrationRef,
    profileId: ProfileId,
    enabled: boolean,
  ): Promise<IntegrationsResponse>;
}

export function createIntegrationRoutes(handlers: IntegrationHandlers) {
  return new Hono()
    .get("/integrations", async (c) => c.json(await handlers.list(), 200))
    .post(
      "/integrations/starters/:starterId",
      zValidator("param", starterIdParam),
      zValidator("json", installStarterInputSchema),
      async (c) =>
        c.json(await handlers.install(c.req.valid("param").starterId, c.req.valid("json")), 200),
    )
    .put(
      "/integrations/mcp/:name",
      zValidator("param", entryNameParam),
      zValidator("json", mcpServerSchema),
      async (c) =>
        c.json(await handlers.saveMcp(c.req.valid("param").name, c.req.valid("json")), 200),
    )
    .delete("/integrations/:kind/:name", zValidator("param", refParam), async (c) =>
      c.json(await handlers.remove(toRef(c.req.valid("param"))), 200),
    )
    .patch(
      "/integrations/:kind/:name/config",
      zValidator("param", skillOrModuleParam),
      zValidator("json", checkIntegrationConnectionInputSchema),
      async (c) => {
        const { kind, name } = c.req.valid("param");

        return c.json(await handlers.saveConfig({ kind, id: name }, c.req.valid("json")), 200);
      },
    )
    .post(
      "/integrations/:kind/:name/check",
      zValidator("param", skillOrModuleParam),
      zValidator("json", checkIntegrationConnectionInputSchema),
      async (c) => {
        const { kind, name } = c.req.valid("param");

        return c.json(await handlers.check({ kind, id: name }, c.req.valid("json")), 200);
      },
    )
    .put(
      "/integrations/:kind/:name/profiles/:profileId",
      zValidator("param", enablementParam),
      zValidator("json", enablementInput),
      async (c) => {
        const param = c.req.valid("param");

        return c.json(
          await handlers.setEnabled(toRef(param), param.profileId, c.req.valid("json").enabled),
          200,
        );
      },
    );
}
