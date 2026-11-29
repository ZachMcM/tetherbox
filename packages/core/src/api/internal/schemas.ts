import { z } from "zod";
import type { IntegrationKind, IntegrationSecret } from "../../integration.ts";
import type { OAuthPresetId } from "../../oauth.ts";
import type { JobKind } from "../../profile.ts";

export const notifyInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  body: z.string().trim().min(1).max(1000),
});
export type NotifyInput = z.infer<typeof notifyInputSchema>;

export type RunIntegrationSummary =
  | {
      id: string;
      name: string;
      kind: IntegrationKind;
      source: { kind: "builtin" } | { kind: "agent"; profileName: string };
      inThisProfile: boolean;
    }
  | {
      id: string;
      name: string;
      kind: JobKind;
      source: { kind: "agent"; profileName: string };
      inThisProfile: boolean;
    };

export type CopiedIntegration =
  | { kind: IntegrationKind | "cron"; name: string; path: string }
  | { kind: "webhook"; name: string; path: string; url: string };

export interface IntegrationSetup {
  secrets: IntegrationSecret[];
  oauthPreset: OAuthPresetId | null;
  cli: { install: boolean; login: boolean } | null;
  setupNote: string | null;
}

export type EnableIntegrationResult =
  | {
      status: "needs_config";
      fields: { key: string; prompt: string; placeholder: string; error: string }[];
    }
  | { status: "enabled"; name: string; path: string; setup: IntegrationSetup };

export interface DisabledIntegration {
  kind: IntegrationKind;
  name: string;
  path: string;
}
