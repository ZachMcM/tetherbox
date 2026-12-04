import type { Context } from "hono";
import type { LlmOAuth } from "../../credentials/llm-oauth.ts";
import type { OAuthStore } from "../../credentials/oauth-store.ts";
import { renderOAuthCallbackPage } from "./oauth-callback-page.ts";

async function callbackPage({
  c,
  returnTo,
  complete,
}: {
  c: Context;
  returnTo: string;
  complete: () => Promise<string>;
}) {
  try {
    const message = await complete();

    return c.html(
      renderOAuthCallbackPage({ outcome: "connected", title: "Connected", message, returnTo }),
      200,
    );
  } catch (error) {
    return c.html(
      renderOAuthCallbackPage({
        outcome: "failed",
        title: "Sign-in failed",
        message: error instanceof Error ? error.message : String(error),
        returnTo,
      }),
      400,
    );
  }
}

export function createOAuthCallbackHandler(oauth: OAuthStore) {
  return (c: Context) => {
    const state = c.req.query("state") ?? null;

    const returnTo = oauth.webLoginReturnPath(state) ?? "/";

    return callbackPage({
      c,
      returnTo,
      complete: async () => {
        const summary = await oauth.completeWebLogin({
          state,
          iss: c.req.query("iss") ?? null,
          code: c.req.query("code") ?? null,
          error: c.req.query("error") ?? null,
          errorDescription: c.req.query("error_description") ?? null,
        });

        return `Tetherbox stored the sign-in for ${summary.secretKey}.`;
      },
    });
  };
}

export function createOpenRouterCallbackHandler(llmOAuth: LlmOAuth) {
  return (c: Context) =>
    callbackPage({
      c,
      returnTo: "/",
      complete: async () => {
        await llmOAuth.completeOpenRouterCallback(
          c.req.param("callbackId") ?? "",
          c.req.query("code"),
        );

        return "Tetherbox stored the OpenRouter sign-in.";
      },
    });
}
