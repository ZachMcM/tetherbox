import {
  integrationKey,
  ownedSecretKeys,
  type IntegrationRef,
  type ProfileId,
  type SecretKey,
} from "@tetherbox/core";
import type { IntegrationRegistry, LoadedIntegrations } from "../profiles/integrations.ts";
import type { LoadedProfile } from "../profiles/registry.ts";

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

export function enabledSecretKeys(
  integrations: IntegrationRegistry,
  profileId: ProfileId,
): Set<SecretKey> {
  const enabled = new Set(integrations.enabledRefs(profileId).map(integrationKey));

  return integrationSecretKeys(integrations.current(), (ref) => enabled.has(integrationKey(ref)));
}

export function webhookSecretKeys(profiles: readonly LoadedProfile[]): Set<SecretKey> {
  return new Set(
    profiles.flatMap((profile) =>
      Array.from(profile.webhooks.values()).flatMap(({ verify }) =>
        verify.kind === "hmac-sha256" ? [verify.secretKey] : [],
      ),
    ),
  );
}
