import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { profileIdSchema, type ProfileId, type SessionId } from "../../../ids.ts";
import type { IntegrationKey } from "../../../integration.ts";
import { buddySchema } from "../../../profile.ts";
import type { SessionRecord } from "../../../session.ts";
import { profileIdParam, sessionIdParam } from "../../params.ts";
import {
  createProfileInputSchema,
  updateProfileInputSchema,
  type ProfileRecord,
} from "../../app/schemas.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";

export const MAX_SESSION_DIGEST_MESSAGES = 20;

const agentBuddySchema = buddySchema.strict().optional();
const createAgentProfileArgsSchema = createProfileInputSchema
  .omit({ model: true })
  .extend({ buddy: agentBuddySchema })
  .strict();
const updateAgentProfileArgsSchema = updateProfileInputSchema
  .omit({ model: true })
  .extend({ buddy: agentBuddySchema })
  .strict();
const listAgentSessionsArgsSchema = z.strictObject({ profileId: profileIdSchema.optional() });
const readAgentSessionArgsSchema = z.strictObject({
  messages: z.coerce.number().int().min(1).max(MAX_SESSION_DIGEST_MESSAGES).default(3),
});
const createAgentSessionArgsSchema = z.strictObject({ prompt: z.string().trim().min(1) });
const sendAgentMessageArgsSchema = z.strictObject({ text: z.string().trim().min(1) });

export interface AgentProfile extends ProfileRecord {
  id: ProfileId;
  enabledIntegrations: IntegrationKey[];
}

export interface SessionDigestMessage {
  role: "user" | "assistant";
  text: string;
  timestamp: string | null;
}

interface SessionDigest {
  session: SessionRecord;
  hasPendingTurns: boolean;
  messages: SessionDigestMessage[];
}

export interface OrchestrationHandlers {
  listProfiles(): Promise<AgentProfile[]>;
  createProfile(input: z.infer<typeof createAgentProfileArgsSchema>): Promise<AgentProfile>;
  updateProfile(
    profileId: ProfileId,
    input: z.infer<typeof updateAgentProfileArgsSchema>,
  ): Promise<AgentProfile>;
  listSessions(profileId: ProfileId | undefined): SessionRecord[];
  readSession(sessionId: SessionId, messages: number): Promise<SessionDigest>;
  createSession(run: RunContext, profileId: ProfileId, prompt: string): SessionRecord;
  sendMessage(run: RunContext, sessionId: SessionId, text: string): void;
}

export function createOrchestrationRoutes(handlers: OrchestrationHandlers) {
  return new Hono<InternalEnv>()
    .get("/rpc/profiles", async (c) => c.json({ profiles: await handlers.listProfiles() }))
    .post("/rpc/profiles", zValidator("json", createAgentProfileArgsSchema), async (c) =>
      c.json({ profile: await handlers.createProfile(c.req.valid("json")) }),
    )
    .patch(
      "/rpc/profiles/:profileId",
      zValidator("param", profileIdParam),
      zValidator("json", updateAgentProfileArgsSchema),
      async (c) =>
        c.json({
          profile: await handlers.updateProfile(
            c.req.valid("param").profileId,
            c.req.valid("json"),
          ),
        }),
    )
    .get("/rpc/sessions", zValidator("query", listAgentSessionsArgsSchema), (c) =>
      c.json({ sessions: handlers.listSessions(c.req.valid("query").profileId) }),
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
    .post(
      "/rpc/profiles/:profileId/sessions",
      zValidator("param", profileIdParam),
      zValidator("json", createAgentSessionArgsSchema),
      (c) =>
        c.json({
          session: handlers.createSession(
            c.get("run"),
            c.req.valid("param").profileId,
            c.req.valid("json").prompt,
          ),
        }),
    )
    .post(
      "/rpc/sessions/:sessionId/messages",
      zValidator("param", sessionIdParam),
      zValidator("json", sendAgentMessageArgsSchema),
      (c) => {
        handlers.sendMessage(
          c.get("run"),
          c.req.valid("param").sessionId,
          c.req.valid("json").text,
        );

        return c.body(null, 204);
      },
    );
}
