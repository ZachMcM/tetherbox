import type { SecretCheckHandlers } from "@tetherbox/core";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import { enabledSecretKeys, webhookSecretKeys } from "../../../credentials/owned-keys.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";

export function createSecretCheckHandlers({
  secrets,
  oauth,
  integrations,
  registry,
}: {
  secrets: SecretStore;
  oauth: OAuthStore;
  integrations: IntegrationRegistry;
  registry: ProfileRegistry;
}): SecretCheckHandlers {
  return {
    async check(run, key) {
      const profile = registry.get(run.profileId);
      const declared =
        enabledSecretKeys(integrations, run.profileId).has(key) ||
        (profile !== undefined && webhookSecretKeys([profile]).has(key));

      if (!declared) {
        return { status: "undeclared" };
      }

      const secret = await secrets.get(key);

      if (secret !== undefined) {
        return { status: "set", kind: secret.binding.kind };
      }

      return (await oauth.has(key)) ? { status: "set", kind: "oauth" } : { status: "missing" };
    },
  };
}
