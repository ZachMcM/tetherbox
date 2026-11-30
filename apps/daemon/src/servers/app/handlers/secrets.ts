import type { ProfileId, SecretHandlers } from "@tetherbox/core";
import type { ProfileSecretStores, SecretStore } from "../../../credentials/secret-store.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "./require-profile.ts";

export function createSecretHandlers({
  secrets,
  profileSecrets,
  registry,
}: {
  secrets: SecretStore;
  profileSecrets: ProfileSecretStores;
  registry: ProfileRegistry;
}): SecretHandlers {
  const storeFor = (profileId: ProfileId) => {
    requireProfile(registry, profileId);

    return profileSecrets(profileId);
  };

  return {
    list: () => secrets.list(),
    async set(key, input) {
      await secrets.set(key, { value: input.value, binding: input.binding });

      return { key, binding: input.binding };
    },
    delete: (key) => secrets.delete(key),
    listForProfile: (profileId) => storeFor(profileId).list(),
    async setForProfile(profileId, key, input) {
      await storeFor(profileId).set(key, { value: input.value, binding: input.binding });

      return { key, binding: input.binding };
    },
    deleteForProfile: (profileId, key) => storeFor(profileId).delete(key),
  };
}
