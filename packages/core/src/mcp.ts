import { z } from "zod";
import { secretKeySchema, type EntryName, type SecretKey } from "./ids.ts";
import { httpsUrlSchema } from "./oauth.ts";

// Legacy configs written before Code Mode was removed still parse as deferred.
export const mcpExposureSchema = z
  .enum(["deferred", "direct", "hidden", "codemode"])
  .transform((exposure): "deferred" | "direct" | "hidden" =>
    exposure === "codemode" ? "deferred" : exposure,
  );
export type McpExposure = z.infer<typeof mcpExposureSchema>;

export const mcpProtocolModeSchema = z.enum(["auto", "2026-07-28"]);
export type McpProtocolMode = z.infer<typeof mcpProtocolModeSchema>;

const RESERVED_AUTHORIZATION_PARAMS = new Set([
  "client_id",
  "code_challenge",
  "code_challenge_method",
  "redirect_uri",
  "resource",
  "response_type",
  "scope",
  "state",
]);

const mcpSignInOptions = {
  scopes: z.array(z.string().min(1)).nonempty().optional(),
  authorizationParams: z
    .record(
      z
        .string()
        .min(1)
        .refine(
          (param) => !RESERVED_AUTHORIZATION_PARAMS.has(param),
          "Tetherbox sets this parameter itself",
        ),
      z.string(),
    )
    .optional(),
};

export const mcpAuthSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("oauth"), ...mcpSignInOptions }),
  z.strictObject({ kind: z.literal("oauth-client"), ...mcpSignInOptions }),
  z.strictObject({ kind: z.literal("api-key") }),
]);
export type McpAuth = z.infer<typeof mcpAuthSchema>;
export type McpAuthKind = McpAuth["kind"];

export type McpOAuthStartResult =
  | { kind: "redirect"; authorizationUrl: string }
  | { kind: "client-required" };

export const mcpServerUrlSchema = httpsUrlSchema.refine(
  (value) => URL.parse(value)?.port === "",
  "the secret proxy reaches only the default https port",
);

export const mcpServerSchema = z.strictObject({
  url: mcpServerUrlSchema,
  description: z.string().trim().min(1).max(300).optional(),
  auth: mcpAuthSchema.default({ kind: "oauth" }),
  protocol: mcpProtocolModeSchema.optional(),
  exposure: mcpExposureSchema.default("deferred"),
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
