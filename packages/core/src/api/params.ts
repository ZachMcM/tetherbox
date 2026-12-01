import { z } from "zod";
import {
  browserSignInIdSchema,
  entryNameSchema,
  profileIdSchema,
  secretKeySchema,
  sessionIdSchema,
} from "../ids.ts";
import { llmProviderSchema } from "../llm-auth.ts";
import { integrationIdSchema } from "../integration.ts";

export const profileIdParam = z.object({ profileId: profileIdSchema });
export const sessionIdParam = z.object({ sessionId: sessionIdSchema });
export const entryNameParam = z.object({ name: entryNameSchema });
export const profileEntryParam = z.object({ profileId: profileIdSchema, name: entryNameSchema });
export const browserSignInIdParam = z.object({ signInId: browserSignInIdSchema });
export const secretKeyParam = z.object({ key: secretKeySchema });
export const llmProviderParam = z.object({ provider: llmProviderSchema });
export const integrationIdParam = z.object({ integrationId: z.string().min(1) });
export const starterIdParam = z.object({ starterId: integrationIdSchema });
