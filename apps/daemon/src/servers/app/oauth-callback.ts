import type { Context } from "hono";
import { renderOAuthCallbackHtml } from "../../credentials/oauth-flow.ts";
import type { OAuthStore } from "../../credentials/oauth-store.ts";
import type { ProfileRegistry } from "../../profiles/registry.ts";

export function createOAuthCallbackHandler(oauth: OAuthStore, registry: ProfileRegistry) {
  return async (c: Context) => {
    try {
      const { profileId, summary } = await oauth.completeWebLogin({
        state: c.req.query("state") ?? null,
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
        renderOAuthCallbackHtml(
          "Tetherbox connected",
          `Stored OAuth credentials for ${summary.secretKey} in profile ${profileId}. You can close this tab or return to Tetherbox.`,
          { returnLink: true },
        ),
        200,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      return c.html(
        renderOAuthCallbackHtml("Authorization failed", message, { returnLink: true }),
        400,
      );
    }
  };
}
