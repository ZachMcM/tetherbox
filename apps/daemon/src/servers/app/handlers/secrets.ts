import type { SecretHandlers, UnusedSecret } from "@tetherbox/core";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import { integrationSecretKeys, webhookSecretKeys } from "../../../credentials/owned-keys.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";

export function createSecretHandlers({
  secrets,
  oauth,
  integrations,
  registry,
}: {
  secrets: SecretStore;
  oauth: OAuthStore;
  integrations: IntegrationRegistry;
  registry: ProfileRegistry;
}): SecretHandlers {
  return {
    list: () => secrets.list(),
    async listUnused() {
      const loaded = await integrations.reload();

      if (loaded.issues.length > 0) {
        return [];
      }

      const owned = new Set([
        ...integrationSecretKeys(loaded),
        ...webhookSecretKeys(registry.all()),
      ]);
      const unusedSecrets = (await secrets.list()).flatMap(({ key, binding }): UnusedSecret[] =>
        binding.kind === "llm" || owned.has(key) ? [] : [{ kind: "secret", key, binding }],
      );
      const unusedLogins = (await oauth.list()).flatMap(({ secretKey, domains }): UnusedSecret[] =>
        owned.has(secretKey) ? [] : [{ kind: "oauth", key: secretKey, domains: [...domains] }],
      );

      return [...unusedSecrets, ...unusedLogins];
    },
    async set(key, input) {
      await secrets.set(key, { value: input.value, binding: input.binding });

      return { key, binding: input.binding };
    },
    delete: (key) => secrets.delete(key),
  };
}
