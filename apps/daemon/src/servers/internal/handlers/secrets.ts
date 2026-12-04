import type { SecretCheckHandlers } from "@tetherbox/core";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import { enabledSecretKeys, webhookSecretKeys } from "../../../credentials/owned-keys.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { IntegrationRegistry } from "../../../bots/integrations.ts";
import type { BotRegistry } from "../../../bots/registry.ts";

export function createSecretCheckHandlers({
  secrets,
  oauth,
  integrations,
  registry,
}: {
  secrets: SecretStore;
  oauth: OAuthStore;
  integrations: IntegrationRegistry;
  registry: BotRegistry;
}): SecretCheckHandlers {
  return {
    async check(run, key) {
      const bot = registry.get(run.botId);
      const declared =
        enabledSecretKeys(integrations, run.botId).has(key) ||
        (bot !== undefined && webhookSecretKeys([bot]).has(key));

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
