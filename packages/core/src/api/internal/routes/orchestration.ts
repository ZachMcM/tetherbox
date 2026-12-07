import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { botIdSchema, runIdSchema, type BotId, type RunId, type SessionId } from "../../../ids.ts";
import { integrationKeySchema } from "../../../integration.ts";
import { buddySchema } from "../../../bot.ts";
import { runRecordSchema, type RunRecord } from "../../../run.ts";
import { sessionRecordSchema, type SessionRecord } from "../../../session.ts";
import { botIdParam, sessionIdParam } from "../../params.ts";
import { botRecordSchema, createBotInputSchema } from "../../app/schemas.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";

export const MAX_SESSION_DIGEST_MESSAGES = 20;

const createOrchestrationBotArgsSchema = createBotInputSchema
  .omit({ model: true })
  .extend({ buddy: buddySchema.strict().optional() })
  .strict();
const updateOrchestrationBotArgsSchema = createOrchestrationBotArgsSchema
  .omit({ id: true })
  .partial({ name: true });
const listAgentSessionsArgsSchema = z.strictObject({ botId: botIdSchema.optional() });
const readAgentSessionArgsSchema = z.strictObject({
  messages: z.coerce.number().int().min(1).max(MAX_SESSION_DIGEST_MESSAGES).default(3),
});
const notifyOnCompleteSchema = z.boolean().default(false);
const createAgentSessionArgsSchema = z.strictObject({
  prompt: z.string().trim().min(1),
  notifyOnComplete: notifyOnCompleteSchema,
});
const sendAgentMessageArgsSchema = z.strictObject({
  text: z.string().trim().min(1),
  notifyOnComplete: notifyOnCompleteSchema,
});
const runIdParam = z.object({ runId: runIdSchema });

export const orchestrationBotSchema = botRecordSchema.extend({
  id: botIdSchema,
  enabledIntegrations: z.array(integrationKeySchema),
});
export type OrchestrationBot = z.infer<typeof orchestrationBotSchema>;

const sessionDigestMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  timestamp: z.string().nullable(),
});
export type SessionDigestMessage = z.infer<typeof sessionDigestMessageSchema>;

export const sessionDigestSchema = z.object({
  session: sessionRecordSchema,
  recentRuns: z.array(runRecordSchema),
  messages: z.array(sessionDigestMessageSchema),
});
type SessionDigest = z.infer<typeof sessionDigestSchema>;

export interface OrchestrationHandlers {
  listBots(): Promise<OrchestrationBot[]>;
  createBot(input: z.infer<typeof createOrchestrationBotArgsSchema>): Promise<OrchestrationBot>;
  updateBot(
    botId: BotId,
    input: z.infer<typeof updateOrchestrationBotArgsSchema>,
  ): Promise<OrchestrationBot>;
  listSessions(botId: BotId | undefined): SessionRecord[];
  readSession(sessionId: SessionId, messages: number): Promise<SessionDigest>;
  readRun(runId: RunId): RunRecord;
  createSession(input: {
    caller: RunContext;
    botId: BotId;
    prompt: string;
    notifyOnComplete: boolean;
  }): { session: SessionRecord; run: RunRecord };
  sendMessage(input: {
    caller: RunContext;
    sessionId: SessionId;
    text: string;
    notifyOnComplete: boolean;
  }): RunRecord;
}

export function createOrchestrationRoutes(handlers: OrchestrationHandlers) {
  return new Hono<InternalEnv>()
    .get("/rpc/bots", async (c) => c.json({ bots: await handlers.listBots() }))
    .post("/rpc/bots", zValidator("json", createOrchestrationBotArgsSchema), async (c) =>
      c.json({ bot: await handlers.createBot(c.req.valid("json")) }),
    )
    .patch(
      "/rpc/bots/:botId",
      zValidator("param", botIdParam),
      zValidator("json", updateOrchestrationBotArgsSchema),
      async (c) =>
        c.json({
          bot: await handlers.updateBot(c.req.valid("param").botId, c.req.valid("json")),
        }),
    )
    .get("/rpc/sessions", zValidator("query", listAgentSessionsArgsSchema), (c) =>
      c.json({ sessions: handlers.listSessions(c.req.valid("query").botId) }),
    )
    .get(
      "/rpc/sessions/:sessionId",
      zValidator("param", sessionIdParam),
      zValidator("query", readAgentSessionArgsSchema),
      async (c) =>
        c.json(
          await handlers.readSession(c.req.valid("param").sessionId, c.req.valid("query").messages),
        ),
    )
    .get("/rpc/runs/:runId", zValidator("param", runIdParam), (c) =>
      c.json({ run: handlers.readRun(c.req.valid("param").runId) }),
    )
    .post(
      "/rpc/bots/:botId/sessions",
      zValidator("param", botIdParam),
      zValidator("json", createAgentSessionArgsSchema),
      (c) =>
        c.json(
          handlers.createSession({
            caller: c.get("run"),
            botId: c.req.valid("param").botId,
            ...c.req.valid("json"),
          }),
        ),
    )
    .post(
      "/rpc/sessions/:sessionId/messages",
      zValidator("param", sessionIdParam),
      zValidator("json", sendAgentMessageArgsSchema),
      (c) =>
        c.json({
          run: handlers.sendMessage({
            caller: c.get("run"),
            sessionId: c.req.valid("param").sessionId,
            ...c.req.valid("json"),
          }),
        }),
    );
}
