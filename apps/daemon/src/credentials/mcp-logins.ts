import { mcpSecretKey } from "@tetherbox/core";
import type { LoadedProfile } from "../profiles/registry.ts";
import type { OAuthStore } from "./oauth-store.ts";

/** Drops MCP logins whose server file now points at another host than the login was made for. */
export async function dropMovedMcpLogins(oauth: OAuthStore, profile: LoadedProfile): Promise<void> {
  const hostByKey = new Map(
    [...profile.mcpServers].map(([name, server]) => [mcpSecretKey(name), new URL(server.url).host]),
  );

  for (const login of await oauth.list(profile.id)) {
    const host = hostByKey.get(login.secretKey);

    if (login.kind === "mcp" && host !== undefined && host !== new URL(login.serverUrl).host) {
      await oauth.logout(profile.id, login.secretKey);
    }
  }
}
