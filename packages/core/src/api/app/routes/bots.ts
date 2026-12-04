import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { EntryName, BotId, SessionId } from "../../../ids.ts";
import { botEntryParam, botIdParam } from "../../params.ts";
import {
  createBotInputSchema,
  updateBotInputSchema,
  type CreateBotInput,
  type BotDetail,
  type BotSummary,
  type UpdateBotInput,
} from "../schemas.ts";

export interface BotHandlers {
  list(): Promise<BotSummary[]> | BotSummary[];
  get(id: BotId): Promise<BotDetail>;
  create(input: CreateBotInput): Promise<{ bot: BotDetail; welcomeSessionId: SessionId | null }>;
  update(id: BotId, input: UpdateBotInput): Promise<BotDetail>;
  delete(id: BotId): Promise<void>;
  cancelPollJob(id: BotId, name: EntryName): { cancelled: boolean };
  cancelReminder(id: BotId, name: EntryName): { cancelled: boolean };
}

export function createBotRoutes(handlers: BotHandlers) {
  return new Hono()
    .get("/bots", async (c) => c.json({ bots: await handlers.list() }, 200))
    .post("/bots", zValidator("json", createBotInputSchema), async (c) =>
      c.json(await handlers.create(c.req.valid("json")), 201),
    )
    .get("/bots/:botId", zValidator("param", botIdParam), async (c) =>
      c.json({ bot: await handlers.get(c.req.valid("param").botId) }, 200),
    )
    .patch(
      "/bots/:botId",
      zValidator("param", botIdParam),
      zValidator("json", updateBotInputSchema),
      async (c) =>
        c.json(
          { bot: await handlers.update(c.req.valid("param").botId, c.req.valid("json")) },
          200,
        ),
    )
    .delete("/bots/:botId", zValidator("param", botIdParam), async (c) => {
      await handlers.delete(c.req.valid("param").botId);

      return c.body(null, 204);
    })
    .delete("/bots/:botId/poll-jobs/:name", zValidator("param", botEntryParam), (c) => {
      const { botId, name } = c.req.valid("param");

      return c.json(handlers.cancelPollJob(botId, name), 200);
    })
    .delete("/bots/:botId/reminders/:name", zValidator("param", botEntryParam), (c) => {
      const { botId, name } = c.req.valid("param");

      return c.json(handlers.cancelReminder(botId, name), 200);
    });
}
