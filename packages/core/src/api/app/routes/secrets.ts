import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { ProfileId, SecretKey } from "../../../ids.ts";
import type { SecretListEntry } from "../../../secrets.ts";
import { profileIdParam, profileSecretKeyParam, secretKeyParam } from "../../params.ts";
import {
  setProfileSecretInputSchema,
  setVmSecretInputSchema,
  type SetProfileSecretInput,
  type SetVmSecretInput,
} from "../schemas.ts";

export interface SecretHandlers {
  list(): Promise<SecretListEntry[]>;
  set(key: SecretKey, input: SetVmSecretInput): Promise<SecretListEntry>;
  delete(key: SecretKey): Promise<void>;
  listForProfile(profileId: ProfileId): Promise<SecretListEntry[]>;
  setForProfile(
    profileId: ProfileId,
    key: SecretKey,
    input: SetProfileSecretInput,
  ): Promise<SecretListEntry>;
  deleteForProfile(profileId: ProfileId, key: SecretKey): Promise<void>;
}

export function createSecretRoutes(handlers: SecretHandlers) {
  return new Hono()
    .get("/secrets", async (c) => c.json({ secrets: await handlers.list() }, 200))
    .put(
      "/secrets/:key",
      zValidator("param", secretKeyParam),
      zValidator("json", setVmSecretInputSchema),
      async (c) =>
        c.json({ secret: await handlers.set(c.req.valid("param").key, c.req.valid("json")) }, 200),
    )
    .delete("/secrets/:key", zValidator("param", secretKeyParam), async (c) => {
      await handlers.delete(c.req.valid("param").key);

      return c.body(null, 204);
    })
    .get("/profiles/:profileId/secrets", zValidator("param", profileIdParam), async (c) =>
      c.json({ secrets: await handlers.listForProfile(c.req.valid("param").profileId) }, 200),
    )
    .put(
      "/profiles/:profileId/secrets/:key",
      zValidator("param", profileSecretKeyParam),
      zValidator("json", setProfileSecretInputSchema),
      async (c) => {
        const { profileId, key } = c.req.valid("param");

        return c.json(
          { secret: await handlers.setForProfile(profileId, key, c.req.valid("json")) },
          200,
        );
      },
    )
    .delete(
      "/profiles/:profileId/secrets/:key",
      zValidator("param", profileSecretKeyParam),
      async (c) => {
        const { profileId, key } = c.req.valid("param");

        await handlers.deleteForProfile(profileId, key);

        return c.body(null, 204);
      },
    );
}
