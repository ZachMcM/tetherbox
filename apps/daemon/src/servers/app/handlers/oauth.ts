import { integrationKey, RpcError, type OAuthHandlers } from "@tetherbox/core";
import { toOAuthStatusEntry, type OAuthStore } from "../../../credentials/oauth-store.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";

export function createOAuthHandlers({
  oauth,
  integrations,
}: {
  oauth: OAuthStore;
  integrations: IntegrationRegistry;
}): OAuthHandlers {
  return {
    async listLogins() {
      return (await oauth.list()).map(toOAuthStatusEntry);
    },
    async startIntegration(ref, key, { origin, returnTo }) {
      const integration = (await integrations.reload()).integrations.find(
        (item) => item.kind === ref.kind && item.id === ref.id,
      );
      const secret = integration?.secrets.find((item) => item.key === key);

      if (secret?.kind !== "oauth") {
        throw new RpcError(404, `${integrationKey(ref)} declares no OAuth sign-in ${key}`);
      }

      return oauth.startWebCustomLogin(secret, {
        redirectUri: `${origin}/api/oauth/callback`,
        returnTo,
      });
    },
    async startMcp(name, { origin, returnTo }, useExistingClient) {
      const { mcpServers } = await integrations.reload();
      const server = mcpServers.get(name);

      if (server === undefined) {
        throw new RpcError(404, `No MCP server "${name}"`);
      }

      return oauth.startWebMcpLogin(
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
    async logout(key) {
      await oauth.logout(key);
    },
  };
}
