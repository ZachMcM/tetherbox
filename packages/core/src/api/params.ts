import { z } from "zod";
import { entryNameSchema, botIdSchema, secretKeySchema, sessionIdSchema } from "../ids.ts";
import { llmProviderSchema } from "../llm-auth.ts";
import { integrationIdSchema } from "../integration.ts";

export const botIdParam = z.object({ botId: botIdSchema });
export const sessionIdParam = z.object({ sessionId: sessionIdSchema });
export const sessionElicitationParam = z.object({
  sessionId: sessionIdSchema,
  elicitationId: z.string().min(1),
});
export const entryNameParam = z.object({ name: entryNameSchema });
export const botEntryParam = z.object({ botId: botIdSchema, name: entryNameSchema });
export const secretKeyParam = z.object({ key: secretKeySchema });
export const llmProviderParam = z.object({ provider: llmProviderSchema });
export const integrationIdParam = z.object({ integrationId: z.string().min(1) });
export const starterIdParam = z.object({ starterId: integrationIdSchema });
