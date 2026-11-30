import { Hono } from "hono";
import { RpcError } from "../../errors.ts";
import { createBrowserRoutes, type BrowserHandlers } from "./browser.ts";
import { createCliRoutes, type CliHandlers } from "./clis.ts";
import { createCredentialRoutes, type CredentialHandlers } from "./credentials.ts";
import { createLlmRoutes, type LlmHandlers } from "./llm.ts";
import { createOAuthRoutes, type OAuthHandlers } from "./oauth.ts";
import { createProfileRoutes, type ProfileHandlers } from "./profiles.ts";
import { createSecretRoutes, type SecretHandlers } from "./secrets.ts";
import { createSessionRoutes, type SessionHandlers } from "./sessions.ts";
import { createSettingsRoutes, type SettingsHandlers } from "./settings.ts";
import { createIntegrationRoutes, type IntegrationHandlers } from "./integrations.ts";

export type {
  BrowserHandlers,
  CliHandlers,
  CredentialHandlers,
  LlmHandlers,
  OAuthHandlers,
  ProfileHandlers,
  SecretHandlers,
  SessionHandlers,
  SettingsHandlers,
  IntegrationHandlers,
};

export interface AppApiHandlers {
  settings: SettingsHandlers;
  profiles: ProfileHandlers;
  integrations: IntegrationHandlers;
  clis: CliHandlers;
  browser: BrowserHandlers;
  sessions: SessionHandlers;
  secrets: SecretHandlers;
  credentials: CredentialHandlers;
  llm: LlmHandlers;
  oauth: OAuthHandlers;
}

/**
 * Typed Hono RPC routes mounted under `/api` on the daemon's private app server. Both `apps/web`
 * and thin CLI shims use the inferred type through `createAppClient`.
 */
export function createAppApi(handlers: AppApiHandlers) {
  return new Hono()
    .onError((error, c) => {
      if (error instanceof RpcError) {
        return c.json({ error: error.message }, error.status);
      }

      console.error(error);

      return c.json(
        { error: error instanceof Error ? error.message : "Internal Server Error" },
        500,
      );
    })
    .route("/", createSettingsRoutes(handlers.settings))
    .route("/", createProfileRoutes(handlers.profiles))
    .route("/", createIntegrationRoutes(handlers.integrations))
    .route("/", createCliRoutes(handlers.clis))
    .route("/", createBrowserRoutes(handlers.browser))
    .route("/", createSessionRoutes(handlers.sessions))
    .route("/", createSecretRoutes(handlers.secrets))
    .route("/", createCredentialRoutes(handlers.credentials))
    .route("/", createLlmRoutes(handlers.llm))
    .route("/", createOAuthRoutes(handlers.oauth));
}

export type AppApi = ReturnType<typeof createAppApi>;
