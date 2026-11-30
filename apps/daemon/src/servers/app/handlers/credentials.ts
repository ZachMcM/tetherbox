import {
  RpcError,
  type CredentialHandlers,
  type CredentialRef,
  type ProfileId,
} from "@tetherbox/core";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import { copyCliLogin } from "../../../clis/profile-homes.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { ProfileSecretStores } from "../../../credentials/secret-store.ts";
import type { IntegrationCatalog } from "../../../profiles/integration-catalog.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "./require-profile.ts";

export function createCredentialHandlers({
  registry,
  profileSecrets,
  oauth,
  catalog,
  agentRunner,
}: {
  registry: ProfileRegistry;
  profileSecrets: ProfileSecretStores;
  oauth: OAuthStore;
  catalog: IntegrationCatalog;
  agentRunner: AgentProcessRunner;
}): CredentialHandlers {
  const copyableCliLogin = (integrationId: string) => {
    const auth = catalog.getCliAuth(integrationId)?.cli.auth;

    return auth?.checkCommand !== undefined && auth.configPaths !== undefined
      ? { checkCommand: auth.checkCommand, configPaths: auth.configPaths }
      : undefined;
  };

  const holds = async (profileId: ProfileId, credential: CredentialRef): Promise<boolean> => {
    switch (credential.kind) {
      case "secret":
        return profileSecrets(profileId).has(credential.key);
      case "oauth":
        return oauth.has(profileId, credential.key);
      case "cli": {
        const login = copyableCliLogin(credential.integrationId);

        if (login === undefined) {
          return false;
        }

        return (await agentRunner.capture(login.checkCommand, { profileId })).code === 0;
      }
      default: {
        const exhaustive: never = credential;

        return exhaustive;
      }
    }
  };

  return {
    async sources(profileId, credential) {
      requireProfile(registry, profileId);

      const others = registry.all().filter((profile) => profile.id !== profileId);
      const held = await Promise.all(others.map((profile) => holds(profile.id, credential)));

      return others.flatMap((profile, index) => (held[index] ? [profile.id] : []));
    },
    async copy(profileId, { from, credential }) {
      requireProfile(registry, profileId);
      requireProfile(registry, from);

      if (from === profileId) {
        throw new RpcError(400, "choose another profile to copy from");
      }

      switch (credential.kind) {
        case "secret": {
          const secret = await profileSecrets(from).get(credential.key);

          if (secret === undefined) {
            throw new RpcError(404, `profile "${from}" has no secret ${credential.key}`);
          }

          await profileSecrets(profileId).set(credential.key, secret);

          return;
        }
        case "oauth":
          if (!(await oauth.copy(from, profileId, credential.key))) {
            throw new RpcError(404, `profile "${from}" has no OAuth login ${credential.key}`);
          }

          return;
        case "cli": {
          const login = copyableCliLogin(credential.integrationId);

          if (login === undefined) {
            throw new RpcError(
              400,
              `${credential.integrationId} does not support copying its login`,
            );
          }

          await copyCliLogin({
            runner: agentRunner,
            from,
            to: profileId,
            configPaths: login.configPaths,
          });

          return;
        }
        default: {
          const exhaustive: never = credential;

          return exhaustive;
        }
      }
    },
  };
}
