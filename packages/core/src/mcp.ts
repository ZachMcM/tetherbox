import { z } from "zod";
import { secretKeySchema, type EntryName, type SecretKey } from "./ids.ts";
import { httpsUrlSchema } from "./oauth.ts";

export const mcpExposureSchema = z.enum(["codemode", "deferred", "direct", "hidden"]);
export type McpExposure = z.infer<typeof mcpExposureSchema>;

export const mcpServerSchema = z.strictObject({
  url: httpsUrlSchema.refine(
    (value) => URL.parse(value)?.port === "",
    "the secret proxy reaches only the default https port",
  ),
  description: z.string().trim().min(1).max(300).optional(),
  exposure: mcpExposureSchema.default("codemode"),
  toolExposure: z.record(z.string().min(1), mcpExposureSchema).optional(),
});
export type McpServer = z.infer<typeof mcpServerSchema>;

export function mcpSecretKey(name: EntryName): SecretKey {
  return secretKeySchema.parse(`MCP_${name.toUpperCase().replaceAll("-", "_")}`);
}
