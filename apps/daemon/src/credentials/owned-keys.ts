import {
  integrationKey,
  ownedSecretKeys,
  type IntegrationRef,
  type BotId,
  type SecretKey,
} from "@tetherbox/core";
import type { IntegrationRegistry, LoadedIntegrations } from "../bots/integrations.ts";
import type { LoadedBot } from "../bots/registry.ts";

export function integrationSecretKeys(
  loaded: LoadedIntegrations,
  include: (ref: IntegrationRef) => boolean = () => true,
): Set<SecretKey> {
  const owners = [
    ...loaded.integrations,
    ...Array.from(loaded.mcpServers.keys(), (name) => ({ kind: "mcp" as const, name })),
  ];

  return new Set(owners.filter(include).flatMap(ownedSecretKeys));
}

export function enabledSecretKeys(integrations: IntegrationRegistry, botId: BotId): Set<SecretKey> {
  const enabled = new Set(integrations.enabledRefs(botId).map(integrationKey));

  return integrationSecretKeys(integrations.current(), (ref) => enabled.has(integrationKey(ref)));
}

export function webhookSecretKeys(bots: readonly LoadedBot[]): Set<SecretKey> {
  return new Set(
    bots.flatMap((bot) =>
      Array.from(bot.webhooks.values()).flatMap(({ verify }) =>
        verify.kind === "hmac-sha256" ? [verify.secretKey] : [],
      ),
    ),
  );
}
