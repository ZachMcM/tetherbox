import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { ProfileId } from "../../../ids.ts";
import { profileIdParam } from "../../params.ts";
import {
  copyCredentialInputSchema,
  credentialRefSchema,
  type CopyCredentialInput,
  type CredentialRef,
} from "../schemas.ts";

export interface CredentialHandlers {
  sources(profileId: ProfileId, credential: CredentialRef): Promise<ProfileId[]>;
  copy(profileId: ProfileId, input: CopyCredentialInput): Promise<void>;
}

export function createCredentialRoutes(handlers: CredentialHandlers) {
  return new Hono()
    .get(
      "/profiles/:profileId/credentials/sources",
      zValidator("param", profileIdParam),
      zValidator("query", credentialRefSchema),
      async (c) =>
        c.json(
          {
            profileIds: await handlers.sources(
              c.req.valid("param").profileId,
              c.req.valid("query"),
            ),
          },
          200,
        ),
    )
    .post(
      "/profiles/:profileId/credentials/copy",
      zValidator("param", profileIdParam),
      zValidator("json", copyCredentialInputSchema),
      async (c) => {
        await handlers.copy(c.req.valid("param").profileId, c.req.valid("json"));

        return c.body(null, 204);
      },
    );
}
