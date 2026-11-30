import { z } from "zod";
import {
  browserSignInIdSchema,
  entryNameSchema,
  profileIdSchema,
  secretKeySchema,
  sessionIdSchema,
} from "../ids.ts";
import { llmProviderSchema } from "../llm-auth.ts";
import { integrationIdSchema, integrationKindSchema } from "../integration.ts";
import { oauthPresetSchema } from "../oauth.ts";

export const profileIdParam = z.object({ profileId: profileIdSchema });
export const sessionIdParam = z.object({ sessionId: sessionIdSchema });
export const entryNameParam = z.object({ name: entryNameSchema });
export const profileEntryParam = z.object({ profileId: profileIdSchema, name: entryNameSchema });
export const browserSignInIdParam = z.object({ signInId: browserSignInIdSchema });
export const secretKeyParam = z.object({ key: secretKeySchema });
export const llmProviderParam = z.object({ provider: llmProviderSchema });
export const profileSecretKeyParam = z.object({ profileId: profileIdSchema, key: secretKeySchema });
export const profileOAuthPresetParam = z.object({
  profileId: profileIdSchema,
  preset: oauthPresetSchema,
});
export const integrationIdParam = z.object({ integrationId: z.string().min(1) });
export const starterIdParam = z.object({ starterId: integrationIdSchema });
export const profileStarterParam = z.object({
  profileId: profileIdSchema,
  starterId: integrationIdSchema,
});
export const profileIntegrationParam = z.object({
  profileId: profileIdSchema,
  integrationId: z.string().min(1),
});
export const profileIntegrationRefParam = z.object({
  profileId: profileIdSchema,
  kind: integrationKindSchema,
  name: integrationIdSchema,
});
export const cliStatusQuery = z.object({ profileId: profileIdSchema.optional() });
