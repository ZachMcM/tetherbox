import { mcpSecretKey } from "@tetherbox/core";
import type { LoadedProfile } from "../profiles/registry.ts";
import type { OAuthStore } from "./oauth-store.ts";
import type { SecretStore } from "./secret-store.ts";

/** Drops MCP credentials that no longer match the server's host or auth kind. */
export async function dropStaleMcpCredentials({
  oauth,
  secrets,
  profile,
}: {
  oauth: OAuthStore;
  secrets: SecretStore;
  profile: LoadedProfile;
}): Promise<void> {
  const logins = await oauth.list(profile.id);

  for (const [name, server] of profile.mcpServers) {
    const key = mcpSecretKey(name);
    const host = new URL(server.url).hostname;
    const usesApiKey = server.auth.kind === "api-key";
    const login = logins.find((entry) => entry.kind === "mcp" && entry.secretKey === key);
    const secret = await secrets.get(key);

    if (login?.kind === "mcp" && (usesApiKey || new URL(login.serverUrl).hostname !== host)) {
      await oauth.logout(profile.id, key);
    }

    if (
      secret !== undefined &&
      (!usesApiKey || secret.binding.kind !== "proxy" || !secret.binding.domains.includes(host))
    ) {
      await secrets.delete(key);
    }
  }
}
