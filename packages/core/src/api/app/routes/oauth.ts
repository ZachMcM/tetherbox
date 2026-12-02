import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { secretKeySchema, type EntryName, type SecretKey } from "../../../ids.ts";
import {
  integrationIdSchema,
  integrationKindSchema,
  type FileIntegrationRef,
} from "../../../integration.ts";
import type { McpOAuthStartResult } from "../../../mcp.ts";
import { oauthStartQuerySchema, type OAuthStatusEntry } from "../../../oauth.ts";
import { requestOrigin } from "../origin.ts";
import { entryNameParam, secretKeyParam } from "../../params.ts";

const integrationOAuthParam = z.object({
  kind: integrationKindSchema,
  name: integrationIdSchema,
  key: secretKeySchema,
});

export interface OAuthRedirect {
  readonly origin: string;
  readonly returnTo: string;
}

export interface OAuthHandlers {
  listLogins(): Promise<OAuthStatusEntry[]>;
  startIntegration(
    ref: FileIntegrationRef,
    key: SecretKey,
    redirect: OAuthRedirect,
  ): Promise<{ authorizationUrl: string }>;
  startMcp(
    name: EntryName,
    redirect: OAuthRedirect,
    useExistingClient: boolean,
  ): Promise<McpOAuthStartResult>;
  logout(key: SecretKey): Promise<void>;
}

export function createOAuthRoutes(handlers: OAuthHandlers) {
  return new Hono()
    .get("/oauth/logins", async (c) => c.json({ logins: await handlers.listLogins() }, 200))
    .post(
      "/integrations/:kind/:name/oauth/:key/start",
      zValidator("param", integrationOAuthParam),
      zValidator("query", oauthStartQuerySchema),
      async (c) => {
        const { kind, name, key } = c.req.valid("param");

        return c.json(
          await handlers.startIntegration({ kind, id: name }, key, {
            origin: requestOrigin(c.req.url, c.req.raw.headers),
            returnTo: c.req.valid("query").returnTo,
          }),
          200,
        );
      },
    )
    .post(
      "/integrations/mcp/:name/oauth/start",
      zValidator("param", entryNameParam),
      zValidator(
        "query",
        oauthStartQuerySchema.extend({ client: z.literal("existing").optional() }),
      ),
      async (c) => {
        const { name } = c.req.valid("param");
        const query = c.req.valid("query");

        return c.json(
          await handlers.startMcp(
            name,
            { origin: requestOrigin(c.req.url, c.req.raw.headers), returnTo: query.returnTo },
            query.client === "existing",
          ),
          200,
        );
      },
    )
    .delete("/oauth/:key", zValidator("param", secretKeyParam), async (c) => {
      const { key } = c.req.valid("param");

      await handlers.logout(key);

      return c.body(null, 204);
    });
}
