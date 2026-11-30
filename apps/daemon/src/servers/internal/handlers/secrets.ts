import type { SecretCheckHandlers } from "@tetherbox/core";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { ProfileSecretStores } from "../../../credentials/secret-store.ts";

export function createSecretCheckHandlers({
  profileSecrets,
  oauth,
}: {
  profileSecrets: ProfileSecretStores;
  oauth: OAuthStore;
}): SecretCheckHandlers {
  return {
    async check({ profileId }, key) {
      const secret = await profileSecrets(profileId).get(key);

      if (secret !== undefined) {
        return { exists: true, kind: secret.binding.kind };
      }

      return (await oauth.has(profileId, key))
        ? { exists: true, kind: "oauth" }
        : { exists: false };
    },
  };
}
