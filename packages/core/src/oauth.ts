import { z } from "zod";
import { secretKeySchema } from "./ids.ts";
import { hostnameSchema } from "./secrets.ts";

export const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => URL.parse(value)?.protocol === "https:", "expected an https:// URL");

export const appReturnPathSchema = z
  .string()
  .max(2048)
  .regex(/^\/(?![/\\])/, "expected a path inside the app");

export const oauthStartQuerySchema = z.object({ returnTo: appReturnPathSchema.optional() });

const nonEmptyHostnamesSchema = z.tuple([hostnameSchema], hostnameSchema);
const nonEmptyStringsSchema = z.tuple([z.string().min(1)], z.string().min(1));

export const customOAuthLoginSchema = z.object({
  secretKey: secretKeySchema,
  authorizationUrl: httpsUrlSchema,
  tokenUrl: httpsUrlSchema,
  domains: nonEmptyHostnamesSchema,
  scopes: nonEmptyStringsSchema,
  clientIdSecretKey: secretKeySchema,
  clientSecretSecretKey: secretKeySchema.optional(),
  extraAuthParams: z.record(z.string().min(1), z.string()).optional(),
});
export type CustomOAuthLoginInput = z.input<typeof customOAuthLoginSchema>;

export const oauthStatusEntrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("custom"),
    secretKey: secretKeySchema,
    tokenUrl: httpsUrlSchema,
    scopes: nonEmptyStringsSchema,
    domains: nonEmptyHostnamesSchema,
    expires: z.string().min(1),
  }),
  z.object({
    kind: z.literal("mcp"),
    secretKey: secretKeySchema,
    serverUrl: httpsUrlSchema,
    domains: nonEmptyHostnamesSchema,
    expires: z.string().min(1),
  }),
]);
export const oauthStatusListSchema = z.array(oauthStatusEntrySchema);
export type OAuthStatusEntry = z.infer<typeof oauthStatusEntrySchema>;
