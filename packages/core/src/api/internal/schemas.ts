import { z } from "zod";
import type { IntegrationKind } from "../../integration.ts";

export const notifyInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(1000),
});
export type NotifyInput = z.infer<typeof notifyInputSchema>;

export const addIntegrationToRunInputSchema = z.object({ integrationId: z.string().min(1) });
export type AddIntegrationToRunInput = z.infer<typeof addIntegrationToRunInputSchema>;

export interface RunIntegrationSummary {
  id: string;
  name: string;
  kind: IntegrationKind;
  source: { kind: "builtin" } | { kind: "agent"; profileName: string };
  inThisProfile: boolean;
}

export interface AddedIntegration {
  id: string;
  name: string;
  path: string;
}
