import { RpcError, type OAuthHandlers } from "@tetherbox/core";
import { toOAuthStatusEntry, type OAuthStore } from "../../../credentials/oauth-store.ts";
import { loadProfile, type ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "./require-profile.ts";

export function createOAuthHandlers({
  oauth,
  registry,
}: {
  oauth: OAuthStore;
  registry: ProfileRegistry;
}): OAuthHandlers {
  return {
    async listLogins(profileId) {
      requireProfile(registry, profileId);

      return (await oauth.list(profileId)).map(toOAuthStatusEntry);
    },
    startCustom(profileId, input, { origin, returnTo }) {
      requireProfile(registry, profileId);

      return oauth.startWebCustomLogin(profileId, input, {
        redirectUri: `${origin}/api/oauth/callback`,
        returnTo,
      });
    },
    async startMcp(profileId, name, { origin, returnTo }, useExistingClient) {
      const profile = requireProfile(registry, profileId);
      const load = await loadProfile(profile.id, profile.dir);
      const server = load.kind === "loaded" ? load.profile.mcpServers.get(name) : undefined;

      if (server === undefined) {
        throw new RpcError(404, `profile "${profileId}" has no MCP server "${name}"`);
      }

      return oauth.startWebMcpLogin(
        profileId,
        {
          name,
          url: server.url,
          auth:
            useExistingClient && server.auth.kind === "oauth"
              ? { kind: "oauth-client" }
              : server.auth,
        },
        { redirectUri: `${origin}/api/oauth/callback`, returnTo },
      );
    },
    async logout(profileId, key) {
      requireProfile(registry, profileId);
      await oauth.logout(profileId, key);
    },
  };
}
