import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { EntryName, ProfileId } from "../../../ids.ts";
import { profileEntryParam, profileIdParam, profileIntegrationParam } from "../../params.ts";
import { mcpServerSchema, type McpServer } from "../../../mcp.ts";
import {
  copyIntegrationInputSchema,
  enableIntegrationInputSchema,
  type CopyIntegrationInput,
  type EnableIntegrationInput,
} from "../../../integration.ts";
import {
  createProfileInputSchema,
  updateProfileInputSchema,
  type CreateProfileInput,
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
  copyIntegration(id: ProfileId, input: CopyIntegrationInput): Promise<ProfileDetail>;
  enableIntegration(id: ProfileId, input: EnableIntegrationInput): Promise<ProfileDetail>;
  updateIntegration(id: ProfileId, integrationId: string): Promise<ProfileDetail>;
  removeIntegration(id: ProfileId, integrationId: string): Promise<ProfileDetail>;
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
      "/profiles/:profileId/integrations/copy",
      zValidator("param", profileIdParam),
      zValidator("json", copyIntegrationInputSchema),
      async (c) =>
        c.json(
          {
            profile: await handlers.copyIntegration(
              c.req.valid("param").profileId,
              c.req.valid("json"),
            ),
          },
          200,
        ),
    )
    .post(
      "/profiles/:profileId/integrations/enable",
      zValidator("param", profileIdParam),
      zValidator("json", enableIntegrationInputSchema),
      async (c) => {
        const { profileId } = c.req.valid("param");

        return c.json(
          { profile: await handlers.enableIntegration(profileId, c.req.valid("json")) },
          200,
        );
      },
    )
    .post(
      "/profiles/:profileId/integrations/:integrationId/update",
      zValidator("param", profileIntegrationParam),
      async (c) => {
        const { profileId, integrationId } = c.req.valid("param");

        return c.json({ profile: await handlers.updateIntegration(profileId, integrationId) }, 200);
      },
    )
    .delete(
      "/profiles/:profileId/integrations/:integrationId",
      zValidator("param", profileIntegrationParam),
      async (c) => {
        const { profileId, integrationId } = c.req.valid("param");

        return c.json({ profile: await handlers.removeIntegration(profileId, integrationId) }, 200);
      },
    );
}
