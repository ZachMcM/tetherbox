import type { Context } from "hono";
import type { LlmOAuth } from "../../credentials/llm-oauth.ts";
import { renderOAuthCallbackPage } from "./oauth-callback-page.ts";

export function createOpenRouterCallbackHandler(llmOAuth: LlmOAuth) {
  return async (c: Context) => {
    try {
      await llmOAuth.completeOpenRouterCallback(
        c.req.param("callbackId") ?? "",
        c.req.query("code"),
      );

      return c.html(
        renderOAuthCallbackPage({
          outcome: "connected",
          title: "Connected",
          message: "Tetherbox stored the OpenRouter sign-in.",
          returnTo: "/",
        }),
        200,
      );
    } catch (error) {
      return c.html(
        renderOAuthCallbackPage({
          outcome: "failed",
          title: "Sign-in failed",
          message: error instanceof Error ? error.message : String(error),
          returnTo: "/",
        }),
        400,
      );
    }
  };
}
