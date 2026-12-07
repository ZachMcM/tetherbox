import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import {
  createChannelInputSchema,
  updateChannelInputSchema,
  type ChannelDetail,
  type UpdateChannelInput,
} from "../../../channel.ts";
import { channelIdSchema, type ChannelId } from "../../../ids.ts";

const channelIdParam = z.object({ channelId: channelIdSchema });

export interface ChannelHandlers {
  list(): Promise<ChannelDetail[]>;
  create(input: z.infer<typeof createChannelInputSchema>): Promise<ChannelDetail>;
  update(channelId: ChannelId, input: UpdateChannelInput): Promise<ChannelDetail>;
  delete(channelId: ChannelId): Promise<void>;
}

export function createChannelRoutes(handlers: ChannelHandlers) {
  return new Hono()
    .get("/channels", async (c) => c.json({ channels: await handlers.list() }, 200))
    .post("/channels", zValidator("json", createChannelInputSchema), async (c) =>
      c.json({ channel: await handlers.create(c.req.valid("json")) }, 201),
    )
    .patch(
      "/channels/:channelId",
      zValidator("param", channelIdParam),
      zValidator("json", updateChannelInputSchema),
      async (c) =>
        c.json(
          {
            channel: await handlers.update(c.req.valid("param").channelId, c.req.valid("json")),
          },
          200,
        ),
    )
    .delete("/channels/:channelId", zValidator("param", channelIdParam), async (c) => {
      await handlers.delete(c.req.valid("param").channelId);

      return c.body(null, 204);
    });
}
