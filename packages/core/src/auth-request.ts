import { z } from "zod";
import { browserLoginUrlSchema } from "./browser.ts";
import { entryNameSchema, secretKeySchema } from "./ids.ts";
import { valueSecretBindingSchema } from "./secrets.ts";
import { integrationIdSchema } from "./integration.ts";

export const REQUEST_AUTH_TOOL_NAME = "request_auth";

export const authRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("value"),
    key: secretKeySchema,
    binding: valueSecretBindingSchema,
  }),
  z.object({ kind: z.literal("mcp"), server: entryNameSchema }),
  z.object({ kind: z.literal("cli-login"), integration: integrationIdSchema }),
  z.object({ kind: z.literal("browser-login"), url: browserLoginUrlSchema }),
]);
export type AuthRequest = z.infer<typeof authRequestSchema>;

export const requestAuthArgsSchema = z.object({
  reason: z.string().min(1).max(500),
  request: authRequestSchema,
});
export type RequestAuthArgs = z.infer<typeof requestAuthArgsSchema>;
