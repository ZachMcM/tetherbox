import type { IntegrationSecret } from "../../integration.ts";
import type { OAuthPresetId } from "../../oauth.ts";

export type StarterSetup =
  | { kind: "mcp"; server: string; setupNote: string | null }
  | {
      kind: "integration";
      secrets: IntegrationSecret[];
      oauthPreset: OAuthPresetId | null;
      cli: { install: boolean; installing: boolean; login: boolean } | null;
      setupNote: string | null;
    };

export type AddStarterResult =
  | {
      status: "needs_config";
      fields: { key: string; prompt: string; placeholder: string; error: string }[];
    }
  | { status: "added"; name: string; path: string; setup: StarterSetup };
