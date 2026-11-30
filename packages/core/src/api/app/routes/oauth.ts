import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { EntryName, ProfileId, SecretKey } from "../../../ids.ts";
import type { McpOAuthStartResult } from "../../../mcp.ts";
import {
  customOAuthLoginSchema,
  type CustomOAuthLoginInput,
  type OAuthStatusEntry,
} from "../../../oauth.ts";
import { requestOrigin } from "../origin.ts";
import { profileEntryParam, profileIdParam, profileSecretKeyParam } from "../../params.ts";

export interface OAuthHandlers {
  listLogins(profileId: ProfileId): Promise<OAuthStatusEntry[]>;
  startCustom(
    profileId: ProfileId,
    input: CustomOAuthLoginInput,
    origin: string,
  ): Promise<{ authorizationUrl: string }>;
  startMcp(
    profileId: ProfileId,
    name: EntryName,
    origin: string,
    useExistingClient: boolean,
  ): Promise<McpOAuthStartResult>;
  logout(profileId: ProfileId, key: SecretKey): Promise<void>;
}

export function createOAuthRoutes(handlers: OAuthHandlers) {
  return new Hono()
    .get("/profiles/:profileId/oauth/logins", zValidator("param", profileIdParam), async (c) =>
      c.json({ logins: await handlers.listLogins(c.req.valid("param").profileId) }, 200),
    )
    .post(
      "/profiles/:profileId/oauth/custom/start",
      zValidator("param", profileIdParam),
      zValidator("json", customOAuthLoginSchema),
      async (c) =>
        c.json(
          await handlers.startCustom(
            c.req.valid("param").profileId,
            c.req.valid("json"),
            requestOrigin(c.req.url, c.req.raw.headers),
          ),
          200,
        ),
    )
    .post(
      "/profiles/:profileId/mcp/:name/oauth/start",
      zValidator("param", profileEntryParam),
      zValidator("query", z.object({ client: z.literal("existing").optional() })),
      async (c) => {
        const { profileId, name } = c.req.valid("param");

        return c.json(
          await handlers.startMcp(
            profileId,
            name,
            requestOrigin(c.req.url, c.req.raw.headers),
            c.req.valid("query").client === "existing",
          ),
          200,
        );
      },
    )
    .delete(
      "/profiles/:profileId/oauth/:key",
      zValidator("param", profileSecretKeyParam),
      async (c) => {
        const { profileId, key } = c.req.valid("param");

        await handlers.logout(profileId, key);

        return c.body(null, 204);
      },
    );
}
