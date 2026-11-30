import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { EntryName, ProfileId } from "../../../ids.ts";
import {
  profileEntryParam,
  profileIdParam,
  profileIntegrationRefParam,
  profileStarterParam,
} from "../../params.ts";
import { mcpServerSchema, type McpServer } from "../../../mcp.ts";
import { addStarterBodySchema, type AddStarterBody } from "../../../integration.ts";
import {
  checkIntegrationConnectionInputSchema,
  createProfileInputSchema,
  updateProfileInputSchema,
  type CheckIntegrationConnectionInput,
  type CreateProfileInput,
  type IntegrationConnectionCheckResult,
  type IntegrationRef,
  type ProfileDetail,
  type ProfileSummary,
  type UpdateProfileInput,
} from "../schemas.ts";

export interface ProfileHandlers {
  list(): Promise<ProfileSummary[]> | ProfileSummary[];
  get(id: ProfileId): Promise<ProfileDetail>;
  create(input: CreateProfileInput): Promise<ProfileDetail>;
  update(id: ProfileId, input: UpdateProfileInput): Promise<ProfileDetail>;
  delete(id: ProfileId): Promise<void>;
  addStarter(id: ProfileId, starterId: string, input: AddStarterBody): Promise<ProfileDetail>;
  removeIntegration(id: ProfileId, ref: IntegrationRef): Promise<ProfileDetail>;
  checkIntegrationConnection(
    id: ProfileId,
    ref: IntegrationRef,
    input: CheckIntegrationConnectionInput,
  ): Promise<IntegrationConnectionCheckResult>;
  saveMcpServer(id: ProfileId, name: EntryName, server: McpServer): Promise<ProfileDetail>;
  removeMcpServer(id: ProfileId, name: EntryName): Promise<ProfileDetail>;
  cancelPollJob(id: ProfileId, name: EntryName): { cancelled: boolean };
  cancelReminder(id: ProfileId, name: EntryName): { cancelled: boolean };
}

export function createProfileRoutes(handlers: ProfileHandlers) {
  return new Hono()
    .get("/profiles", async (c) => c.json({ profiles: await handlers.list() }, 200))
    .post("/profiles", zValidator("json", createProfileInputSchema), async (c) =>
      c.json({ profile: await handlers.create(c.req.valid("json")) }, 201),
    )
    .get("/profiles/:profileId", zValidator("param", profileIdParam), async (c) =>
      c.json({ profile: await handlers.get(c.req.valid("param").profileId) }, 200),
    )
    .patch(
      "/profiles/:profileId",
      zValidator("param", profileIdParam),
      zValidator("json", updateProfileInputSchema),
      async (c) =>
        c.json(
          { profile: await handlers.update(c.req.valid("param").profileId, c.req.valid("json")) },
          200,
        ),
    )
    .delete("/profiles/:profileId", zValidator("param", profileIdParam), async (c) => {
      await handlers.delete(c.req.valid("param").profileId);

      return c.body(null, 204);
    })
    .put(
      "/profiles/:profileId/mcp/:name",
      zValidator("param", profileEntryParam),
      zValidator("json", mcpServerSchema),
      async (c) => {
        const { profileId, name } = c.req.valid("param");

        return c.json(
          { profile: await handlers.saveMcpServer(profileId, name, c.req.valid("json")) },
          200,
        );
      },
    )
    .delete("/profiles/:profileId/mcp/:name", zValidator("param", profileEntryParam), async (c) => {
      const { profileId, name } = c.req.valid("param");

      return c.json({ profile: await handlers.removeMcpServer(profileId, name) }, 200);
    })
    .delete("/profiles/:profileId/poll-jobs/:name", zValidator("param", profileEntryParam), (c) => {
      const { profileId, name } = c.req.valid("param");

      return c.json(handlers.cancelPollJob(profileId, name), 200);
    })
    .delete("/profiles/:profileId/reminders/:name", zValidator("param", profileEntryParam), (c) => {
      const { profileId, name } = c.req.valid("param");

      return c.json(handlers.cancelReminder(profileId, name), 200);
    })
    .post(
      "/profiles/:profileId/starters/:starterId",
      zValidator("param", profileStarterParam),
      zValidator("json", addStarterBodySchema),
      async (c) => {
        const { profileId, starterId } = c.req.valid("param");

        return c.json(
          { profile: await handlers.addStarter(profileId, starterId, c.req.valid("json")) },
          200,
        );
      },
    )
    .post(
      "/profiles/:profileId/integrations/:kind/:name/check",
      zValidator("param", profileIntegrationRefParam),
      zValidator("json", checkIntegrationConnectionInputSchema),
      async (c) => {
        const { profileId, kind, name } = c.req.valid("param");

        return c.json(
          await handlers.checkIntegrationConnection(profileId, { kind, name }, c.req.valid("json")),
          200,
        );
      },
    )
    .delete(
      "/profiles/:profileId/integrations/:kind/:name",
      zValidator("param", profileIntegrationRefParam),
      async (c) => {
        const { profileId, kind, name } = c.req.valid("param");

        return c.json(
          { profile: await handlers.removeIntegration(profileId, { kind, name }) },
          200,
        );
      },
    );
}
