import { getOAuthProvider, oauthPresets, type OAuthHandlers } from "@tetherbox/core";
import { toOAuthStatusEntry, type OAuthStore } from "../../../credentials/oauth-store.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "./require-profile.ts";

export function createOAuthHandlers({
  oauth,
  secrets,
  registry,
}: {
  oauth: OAuthStore;
  secrets: SecretStore;
  registry: ProfileRegistry;
}): OAuthHandlers {
  return {
    async listPresets() {
      const secretKeys = new Set((await secrets.list()).map((entry) => entry.key));

      return oauthPresets.map((preset) => {
        const provider = getOAuthProvider(preset.provider);

        return {
          id: preset.id,
          provider: preset.provider,
          label: preset.label,
          secretKey: preset.secretKey,
          domains: preset.domains,
          defaultScopeMode: preset.defaultScopeMode,
          clientIdSecretKey: provider.clientIdSecretKey,
          clientSecretSecretKey: provider.clientSecretSecretKey,
          hasClientCredentials:
            secretKeys.has(provider.clientIdSecretKey) &&
            secretKeys.has(provider.clientSecretSecretKey),
        };
      });
    },
    async listLogins(profileId) {
      requireProfile(registry, profileId);

      return (await oauth.list(profileId)).map(toOAuthStatusEntry);
    },
    startPreset(profileId, preset, input, origin) {
      requireProfile(registry, profileId);

      return oauth.startWebPresetLogin(profileId, preset, {
        redirectUri: `${origin}/api/oauth/callback`,
        scopeMode: input.scopeMode,
      });
    },
    startCustom(profileId, input, origin) {
      requireProfile(registry, profileId);

      return oauth.startWebCustomLogin(profileId, input, `${origin}/api/oauth/callback`);
    },
    async logout(profileId, target) {
      requireProfile(registry, profileId);
      await oauth.logout(profileId, target);
    },
  };
}
