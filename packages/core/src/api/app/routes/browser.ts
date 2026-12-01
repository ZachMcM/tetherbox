import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { BrowserSignInId } from "../../../ids.ts";
import { browserSignInIdParam } from "../../params.ts";
import {
  startBrowserSignInInputSchema,
  type BrowserSignIn,
  type StartBrowserSignInInput,
} from "../schemas.ts";

export interface BrowserHandlers {
  startSignIn(input: StartBrowserSignInInput): Promise<BrowserSignIn>;
  endSignIn(signInId: BrowserSignInId): Promise<void>;
}

export function createBrowserRoutes(handlers: BrowserHandlers) {
  return new Hono()
    .post("/browser/sign-ins", zValidator("json", startBrowserSignInInputSchema), async (c) =>
      c.json(
        {
          signIn: await handlers.startSignIn(c.req.valid("json")),
        },
        200,
      ),
    )
    .delete("/browser/sign-ins/:signInId", zValidator("param", browserSignInIdParam), async (c) => {
      await handlers.endSignIn(c.req.valid("param").signInId);

      return c.body(null, 204);
    });
}
