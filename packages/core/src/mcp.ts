import { z } from "zod";
import { secretKeySchema, type EntryName, type SecretKey } from "./ids.ts";
import { httpsUrlSchema } from "./oauth.ts";

export const mcpExposureSchema = z.enum(["codemode", "deferred", "direct", "hidden"]);
export type McpExposure = z.infer<typeof mcpExposureSchema>;

export const mcpAuthSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("oauth") }),
  z.strictObject({ kind: z.literal("oauth-client") }),
  z.strictObject({ kind: z.literal("api-key") }),
]);
export type McpAuth = z.infer<typeof mcpAuthSchema>;
export type McpAuthKind = McpAuth["kind"];

export type McpOAuthStartResult =
  | { kind: "redirect"; authorizationUrl: string }
  | { kind: "client-required" };

export const mcpServerSchema = z.strictObject({
  url: httpsUrlSchema.refine(
    (value) => URL.parse(value)?.port === "",
    "the secret proxy reaches only the default https port",
  ),
  description: z.string().trim().min(1).max(300).optional(),
  auth: mcpAuthSchema.default({ kind: "oauth" }),
  exposure: mcpExposureSchema.default("codemode"),
  toolExposure: z.record(z.string().min(1), mcpExposureSchema).optional(),
});
export type McpServer = z.infer<typeof mcpServerSchema>;

export function mcpSecretKey(name: EntryName): SecretKey {
  return secretKeySchema.parse(`MCP_${name.toUpperCase().replaceAll("-", "_")}`);
}

export function mcpClientSecretKeys(name: EntryName): {
  clientId: SecretKey;
  clientSecret: SecretKey;
} {
  const base = mcpSecretKey(name);

  return {
    clientId: secretKeySchema.parse(`${base}_CLIENT_ID`),
    clientSecret: secretKeySchema.parse(`${base}_CLIENT_SECRET`),
  };
}
