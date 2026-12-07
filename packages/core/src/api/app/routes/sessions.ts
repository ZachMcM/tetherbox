import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { botIdSchema, type BotId, type SessionId } from "../../../ids.ts";
import {
  mcpElicitationResponseSchema,
  type McpElicitationResponse,
} from "../../../mcp-elicitation.ts";
import {
  SESSION_SEARCH_QUERY_MAX_LENGTH,
  type SessionRecord,
  type SessionSearchMatch,
  type TranscriptEntry,
} from "../../../session.ts";
import { botIdParam, sessionElicitationParam, sessionIdParam } from "../../params.ts";
import {
  createSessionInputSchema,
  rewindSessionInputSchema,
  sendSessionMessageInputSchema,
  updateSessionInputSchema,
  type CreateSessionInput,
  type RewindSessionInput,
  type SendSessionMessageInput,
  type UpdateSessionInput,
} from "../schemas.ts";

export interface SessionHandlers {
  list(botId?: BotId): SessionRecord[];
  search(query: string): Promise<SessionSearchMatch[]>;
  create(botId: BotId, input: CreateSessionInput): SessionRecord;
  get(sessionId: SessionId): Promise<{ session: SessionRecord; entries: TranscriptEntry[] }>;
  sendMessage(
    sessionId: SessionId,
    input: SendSessionMessageInput,
  ): Promise<{ accepted: true; sessionId: SessionId }>;
  rewind(sessionId: SessionId, input: RewindSessionInput): Promise<SessionRecord>;
  abort(sessionId: SessionId): { aborted: boolean };
  respondToElicitation(
    sessionId: SessionId,
    elicitationId: string,
    response: McpElicitationResponse,
  ): { resolved: true };
  update(sessionId: SessionId, input: UpdateSessionInput): SessionRecord;
  delete(sessionId: SessionId): Promise<void>;
}

export function createSessionRoutes(handlers: SessionHandlers) {
  return new Hono()
    .get("/sessions", zValidator("query", z.object({ botId: botIdSchema.optional() })), (c) =>
      c.json({ sessions: handlers.list(c.req.valid("query").botId) }, 200),
    )
    .get(
      "/sessions/search",
      zValidator(
        "query",
        z.object({ q: z.string().trim().min(1).max(SESSION_SEARCH_QUERY_MAX_LENGTH) }),
      ),
      async (c) => c.json({ matches: await handlers.search(c.req.valid("query").q) }, 200),
    )
    .post(
      "/bots/:botId/sessions",
      zValidator("param", botIdParam),
      zValidator("json", createSessionInputSchema),
      (c) =>
        c.json({ session: handlers.create(c.req.valid("param").botId, c.req.valid("json")) }, 201),
    )
    .get("/sessions/:sessionId", zValidator("param", sessionIdParam), async (c) =>
      c.json(await handlers.get(c.req.valid("param").sessionId), 200),
    )
    .post(
      "/sessions/:sessionId/messages",
      zValidator("param", sessionIdParam),
      zValidator("json", sendSessionMessageInputSchema),
      async (c) =>
        c.json(
          await handlers.sendMessage(c.req.valid("param").sessionId, c.req.valid("json")),
          202,
        ),
    )
    .post(
      "/sessions/:sessionId/rewind",
      zValidator("param", sessionIdParam),
      zValidator("json", rewindSessionInputSchema),
      async (c) =>
        c.json(
          { session: await handlers.rewind(c.req.valid("param").sessionId, c.req.valid("json")) },
          200,
        ),
    )
    .post("/sessions/:sessionId/abort", zValidator("param", sessionIdParam), (c) =>
      c.json(handlers.abort(c.req.valid("param").sessionId), 200),
    )
    .post(
      "/sessions/:sessionId/elicitations/:elicitationId",
      zValidator("param", sessionElicitationParam),
      zValidator("json", mcpElicitationResponseSchema),
      (c) => {
        const { sessionId, elicitationId } = c.req.valid("param");

        return c.json(
          handlers.respondToElicitation(sessionId, elicitationId, c.req.valid("json")),
          200,
        );
      },
    )
    .patch(
      "/sessions/:sessionId",
      zValidator("param", sessionIdParam),
      zValidator("json", updateSessionInputSchema),
      (c) =>
        c.json(
          { session: handlers.update(c.req.valid("param").sessionId, c.req.valid("json")) },
          200,
        ),
    )
    .delete("/sessions/:sessionId", zValidator("param", sessionIdParam), async (c) => {
      await handlers.delete(c.req.valid("param").sessionId);

      return c.body(null, 204);
    });
}
