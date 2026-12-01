import type { Context } from "hono";
import type { OAuthStore } from "../../credentials/oauth-store.ts";
import type { ProfileRegistry } from "../../profiles/registry.ts";
import { renderOAuthCallbackPage } from "./oauth-callback-page.ts";

export function createOAuthCallbackHandler(oauth: OAuthStore, registry: ProfileRegistry) {
  return async (c: Context) => {
    const state = c.req.query("state") ?? null;
    const returnTo = oauth.webLoginReturnPath(state) ?? "/";

    try {
      const { profileId, summary } = await oauth.completeWebLogin({
        state,
        iss: c.req.query("iss") ?? null,
        code: c.req.query("code") ?? null,
        error: c.req.query("error") ?? null,
        errorDescription: c.req.query("error_description") ?? null,
      });

      if (registry.get(profileId) === undefined) {
        await oauth.logout(profileId, summary.secretKey);

        throw new Error(`Profile ${profileId} was deleted before the sign-in finished.`);
      }

      return c.html(
        renderOAuthCallbackPage({
          outcome: "connected",
          title: "Connected",
          message: `Tetherbox stored the sign-in for ${summary.secretKey} in the ${profileId} profile.`,
          returnTo,
        }),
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
  };
}
