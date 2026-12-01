import { z } from "zod";
import { browserLoginUrlSchema } from "./browser.ts";
import { integrationRefSchema } from "./integration.ts";

export const REQUEST_SETUP_TOOL_NAME = "request_setup";

const setupRequestTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("integration"), ref: integrationRefSchema }),
  z.object({ kind: z.literal("browser-login"), url: browserLoginUrlSchema }),
]);

export const requestSetupArgsSchema = z.object({
  reason: z.string().min(1).max(500),
  target: setupRequestTargetSchema,
});
export type RequestSetupArgs = z.infer<typeof requestSetupArgsSchema>;
