import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { SecretKey } from "../../../ids.ts";
import type { SecretListEntry, UnusedSecret } from "../../../secrets.ts";
import { secretKeyParam } from "../../params.ts";
import { setVmSecretInputSchema, type SetVmSecretInput } from "../schemas.ts";

export interface SecretHandlers {
  list(): Promise<SecretListEntry[]>;
  listUnused(): Promise<UnusedSecret[]>;
  set(key: SecretKey, input: SetVmSecretInput): Promise<SecretListEntry>;
  delete(key: SecretKey): Promise<void>;
}

export function createSecretRoutes(handlers: SecretHandlers) {
  return new Hono()
    .get("/secrets", async (c) => c.json({ secrets: await handlers.list() }, 200))
    .get("/secrets/unused", async (c) => c.json({ unused: await handlers.listUnused() }, 200))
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
    });
}
