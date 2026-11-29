import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { BrowserSignInId, ProfileId } from "../../../ids.ts";
import { browserSignInIdParam, profileIdParam } from "../../params.ts";
import {
  startBrowserSignInInputSchema,
  type BrowserSignIn,
  type StartBrowserSignInInput,
} from "../schemas.ts";

export interface BrowserHandlers {
  startSignIn(profileId: ProfileId, input: StartBrowserSignInInput): Promise<BrowserSignIn>;
  endSignIn(signInId: BrowserSignInId): Promise<void>;
}

export function createBrowserRoutes(handlers: BrowserHandlers) {
  return new Hono()
    .post(
      "/profiles/:profileId/browser/sign-ins",
      zValidator("param", profileIdParam),
      zValidator("json", startBrowserSignInInputSchema),
      async (c) =>
        c.json(
          {
            signIn: await handlers.startSignIn(c.req.valid("param").profileId, c.req.valid("json")),
          },
          200,
        ),
    )
    .delete("/browser/sign-ins/:signInId", zValidator("param", browserSignInIdParam), async (c) => {
      await handlers.endSignIn(c.req.valid("param").signInId);

      return c.body(null, 204);
    });
}
