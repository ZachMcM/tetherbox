import { z } from "zod";
import { browserLoginUrlSchema } from "./browser.ts";
import { integrationRefSchema } from "./integration.ts";

export const SHOW_SETUP_LINK_TOOL_NAME = "show_setup_link";

const setupLinkTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("integration"), ref: integrationRefSchema }),
  z.object({ kind: z.literal("browser-login"), url: browserLoginUrlSchema }),
]);

export const showSetupLinkArgsSchema = z.object({
  reason: z.string().min(1).max(500),
  target: setupLinkTargetSchema,
});
export type ShowSetupLinkArgs = z.infer<typeof showSetupLinkArgsSchema>;
