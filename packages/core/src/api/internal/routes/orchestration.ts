import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { botIdSchema, runIdSchema, type BotId, type RunId, type SessionId } from "../../../ids.ts";
import type { IntegrationKey } from "../../../integration.ts";
import { buddySchema } from "../../../bot.ts";
import type { RunRecord } from "../../../run.ts";
import type { SessionRecord } from "../../../session.ts";
import { botIdParam, sessionIdParam } from "../../params.ts";
import { createBotInputSchema, type BotRecord } from "../../app/schemas.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";

export const MAX_SESSION_DIGEST_MESSAGES = 20;

const createAgentBotArgsSchema = createBotInputSchema
  .omit({ model: true })
  .extend({ buddy: buddySchema.strict().optional() })
  .strict();
const updateAgentBotArgsSchema = createAgentBotArgsSchema
  .omit({ id: true })
  .partial({ name: true });
const listAgentSessionsArgsSchema = z.strictObject({ botId: botIdSchema.optional() });
const readAgentSessionArgsSchema = z.strictObject({
  messages: z.coerce.number().int().min(1).max(MAX_SESSION_DIGEST_MESSAGES).default(3),
});
const createAgentSessionArgsSchema = z.strictObject({ prompt: z.string().trim().min(1) });
const sendAgentMessageArgsSchema = z.strictObject({ text: z.string().trim().min(1) });
const runIdParam = z.object({ runId: runIdSchema });

export interface AgentBot extends BotRecord {
  id: BotId;
  enabledIntegrations: IntegrationKey[];
}

export interface SessionDigestMessage {
  role: "user" | "assistant";
  text: string;
  timestamp: string | null;
}

interface SessionDigest {
  session: SessionRecord;
  recentRuns: RunRecord[];
  messages: SessionDigestMessage[];
}

export interface OrchestrationHandlers {
  listBots(): Promise<AgentBot[]>;
  createBot(input: z.infer<typeof createAgentBotArgsSchema>): Promise<AgentBot>;
  updateBot(botId: BotId, input: z.infer<typeof updateAgentBotArgsSchema>): Promise<AgentBot>;
  listSessions(botId: BotId | undefined): SessionRecord[];
  readSession(sessionId: SessionId, messages: number): Promise<SessionDigest>;
  readRun(runId: RunId): RunRecord;
  createSession(
    run: RunContext,
    botId: BotId,
    prompt: string,
  ): { session: SessionRecord; run: RunRecord };
  sendMessage(run: RunContext, sessionId: SessionId, text: string): RunRecord;
}

export function createOrchestrationRoutes(handlers: OrchestrationHandlers) {
  return new Hono<InternalEnv>()
    .get("/rpc/bots", async (c) => c.json({ bots: await handlers.listBots() }))
    .post("/rpc/bots", zValidator("json", createAgentBotArgsSchema), async (c) =>
      c.json({ bot: await handlers.createBot(c.req.valid("json")) }),
    )
    .patch(
      "/rpc/bots/:botId",
      zValidator("param", botIdParam),
      zValidator("json", updateAgentBotArgsSchema),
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
          handlers.createSession(
            c.get("run"),
            c.req.valid("param").botId,
            c.req.valid("json").prompt,
          ),
        ),
    )
    .post(
      "/rpc/sessions/:sessionId/messages",
      zValidator("param", sessionIdParam),
      zValidator("json", sendAgentMessageArgsSchema),
      (c) =>
        c.json({
          run: handlers.sendMessage(
            c.get("run"),
            c.req.valid("param").sessionId,
            c.req.valid("json").text,
          ),
        }),
    );
}
