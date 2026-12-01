import { mcpSecretKey, type EntryName, type McpServer } from "@tetherbox/core";
import type { OAuthStore } from "./oauth-store.ts";
import type { SecretStore } from "./secret-store.ts";

/** Drops MCP credentials that no longer match the server's host or auth kind. */
export async function dropStaleMcpCredentials({
  oauth,
  secrets,
  mcpServers,
}: {
  oauth: OAuthStore;
  secrets: SecretStore;
  mcpServers: ReadonlyMap<EntryName, McpServer>;
}): Promise<void> {
  const logins = await oauth.list();

  for (const [name, server] of mcpServers) {
    const key = mcpSecretKey(name);
    const host = new URL(server.url).hostname;
    const usesApiKey = server.auth.kind === "api-key";
    const login = logins.find((entry) => entry.kind === "mcp" && entry.secretKey === key);
    const secret = await secrets.get(key);

    if (login?.kind === "mcp" && (usesApiKey || new URL(login.serverUrl).hostname !== host)) {
      await oauth.logout(key);
    }

    if (
      secret?.binding.kind === "proxy" &&
      (!usesApiKey || !secret.binding.domains.includes(host))
    ) {
      await secrets.delete(key);
    }
  }
}
