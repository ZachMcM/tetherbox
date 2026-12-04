import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { profileIdSchema, type ProfileId, type SessionId } from "../../../ids.ts";
import type { IntegrationKey } from "../../../integration.ts";
import type { SessionRecord } from "../../../session.ts";
import { profileIdParam, sessionIdParam } from "../../params.ts";
import {
  createProfileInputSchema,
  createSessionInputSchema,
  updateProfileInputSchema,
  type ProfileRecord,
} from "../../app/schemas.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";

export const MAX_SESSION_DIGEST_MESSAGES = 20;

export const createAgentProfileArgsSchema = createProfileInputSchema.omit({ model: true }).strict();
export type CreateAgentProfileArgs = z.infer<typeof createAgentProfileArgsSchema>;

export const updateAgentProfileArgsSchema = updateProfileInputSchema.omit({ model: true }).strict();
export type UpdateAgentProfileArgs = z.infer<typeof updateAgentProfileArgsSchema>;

export const listAgentSessionsArgsSchema = z.strictObject({
  profileId: profileIdSchema.optional(),
});

export const readAgentSessionArgsSchema = z.strictObject({
  messages: z.coerce.number().int().min(1).max(MAX_SESSION_DIGEST_MESSAGES).default(3),
});

export const createAgentSessionArgsSchema = createSessionInputSchema
  .omit({ model: true })
  .extend({ prompt: z.string().trim().min(1) })
  .strict();
export type CreateAgentSessionArgs = z.infer<typeof createAgentSessionArgsSchema>;

export const sendAgentMessageArgsSchema = z.strictObject({
  text: z.string().trim().min(1),
});
export type SendAgentMessageArgs = z.infer<typeof sendAgentMessageArgsSchema>;

export interface AgentProfile extends ProfileRecord {
  id: ProfileId;
  enabledIntegrations: IntegrationKey[];
}

export interface SessionDigestMessage {
  role: "user" | "assistant";
  text: string;
  timestamp: string | null;
}

export interface SessionDigest {
  session: SessionRecord;
  messages: SessionDigestMessage[];
}

export interface OrchestrationHandlers {
  listProfiles(run: RunContext): Promise<AgentProfile[]>;
  createProfile(run: RunContext, input: CreateAgentProfileArgs): Promise<AgentProfile>;
  updateProfile(
    run: RunContext,
    profileId: ProfileId,
    input: UpdateAgentProfileArgs,
  ): Promise<AgentProfile>;
  listSessions(run: RunContext, profileId: ProfileId | undefined): SessionRecord[];
  readSession(run: RunContext, sessionId: SessionId, messages: number): Promise<SessionDigest>;
  createSession(
    run: RunContext,
    profileId: ProfileId,
    input: CreateAgentSessionArgs,
  ): SessionRecord;
  sendMessage(
    run: RunContext,
    sessionId: SessionId,
    input: SendAgentMessageArgs,
  ): { accepted: true; sessionId: SessionId };
}

export function createOrchestrationRoutes(handlers: OrchestrationHandlers) {
  return new Hono<InternalEnv>()
    .get("/rpc/profiles", async (c) =>
      c.json({ profiles: await handlers.listProfiles(c.get("run")) }),
    )
    .post("/rpc/profiles", zValidator("json", createAgentProfileArgsSchema), async (c) =>
      c.json({ profile: await handlers.createProfile(c.get("run"), c.req.valid("json")) }),
    )
    .patch(
      "/rpc/profiles/:profileId",
      zValidator("param", profileIdParam),
      zValidator("json", updateAgentProfileArgsSchema),
      async (c) =>
        c.json({
          profile: await handlers.updateProfile(
            c.get("run"),
            c.req.valid("param").profileId,
            c.req.valid("json"),
          ),
        }),
    )
    .get("/rpc/sessions", zValidator("query", listAgentSessionsArgsSchema), (c) =>
      c.json({
        sessions: handlers.listSessions(c.get("run"), c.req.valid("query").profileId),
      }),
    )
    .get(
      "/rpc/sessions/:sessionId",
      zValidator("param", sessionIdParam),
      zValidator("query", readAgentSessionArgsSchema),
      async (c) =>
        c.json(
          await handlers.readSession(
            c.get("run"),
            c.req.valid("param").sessionId,
            c.req.valid("query").messages,
          ),
        ),
    )
    .post(
      "/rpc/profiles/:profileId/sessions",
      zValidator("param", profileIdParam),
      zValidator("json", createAgentSessionArgsSchema),
      (c) =>
        c.json({
          session: handlers.createSession(
            c.get("run"),
            c.req.valid("param").profileId,
            c.req.valid("json"),
          ),
        }),
    )
    .post(
      "/rpc/sessions/:sessionId/messages",
      zValidator("param", sessionIdParam),
      zValidator("json", sendAgentMessageArgsSchema),
      (c) =>
        c.json(
          handlers.sendMessage(c.get("run"), c.req.valid("param").sessionId, c.req.valid("json")),
        ),
    );
}
