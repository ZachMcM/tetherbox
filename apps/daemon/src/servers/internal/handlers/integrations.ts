import { join } from "node:path";
import {
  integrationEntryPath,
  integrationKey,
  integrationsLayout,
  mcpSecretKey,
  parseIntegrationConfig,
  RpcError,
  starterConfigKeys,
  starterRef,
  type AgentIntegrationHandlers,
  type Integration,
  type EntryName,
  type IntegrationRef,
  type McpServer,
} from "@tetherbox/core";
import { getStarter, starters } from "@tetherbox/starters";
import type { CliStatusProbe } from "../../../clis/status.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import { pathExists } from "../../../file-store.ts";
import type { IntegrationRegistry, LoadedIntegrations } from "../../../profiles/integrations.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "../../app/handlers/require-profile.ts";

export function createAgentIntegrationHandlers({
  integrations,
  registry,
  secrets,
  oauth,
  cliStatus,
}: {
  integrations: IntegrationRegistry;
  registry: ProfileRegistry;
  secrets: SecretStore;
  oauth: OAuthStore;
  cliStatus: CliStatusProbe;
}): AgentIntegrationHandlers {
  async function setupChecks(loaded: LoadedIntegrations) {
    const [secretEntries, logins] = await Promise.all([secrets.list(), oauth.list()]);
    const storedSecrets = new Map(secretEntries.map(({ key, binding }) => [key, binding]));
    const loginKeys = (kind: "custom" | "mcp") =>
      new Set(logins.flatMap((entry) => (entry.kind === kind ? [entry.secretKey] : [])));
    const mcpLogins = loginKeys("mcp");
    const customLogins = loginKeys("custom");

    return {
      async file(integration: Integration) {
        if (!parseIntegrationConfig(integration, loaded.config[integration.id] ?? {}).ok) {
          return true;
        }

        if (
          integration.secrets.some(
            (secret) => !(secret.kind === "oauth" ? customLogins : storedSecrets).has(secret.key),
          )
        ) {
          return true;
        }

        if (integration.cli === undefined) {
          return false;
        }

        const status = await cliStatus.inspect(integration.cli);

        return status.kind !== "installed" || status.auth === "unauthenticated";
      },
      mcp(name: EntryName, server: McpServer) {
        const key = mcpSecretKey(name);

        if (server.auth.kind === "api-key") {
          const binding = storedSecrets.get(key);

          return (
            binding?.kind !== "proxy" || !binding.domains.includes(new URL(server.url).hostname)
          );
        }

        return !mcpLogins.has(key);
      },
    };
  }

  async function setupStatus(loaded: LoadedIntegrations, ref: IntegrationRef) {
    const checks = await setupChecks(loaded);

    if (ref.kind === "mcp") {
      const server = loaded.mcpServers.get(ref.name);

      return { ref, needsSetup: server === undefined || checks.mcp(ref.name, server) };
    }

    const integration = loaded.integrations.find(
      (entry) => entry.kind === ref.kind && entry.id === ref.id,
    );

    return { ref, needsSetup: integration === undefined || (await checks.file(integration)) };
  }

  return {
    async list({ profileId }) {
      const loaded = await integrations.reload();
      const enabled = new Set(integrations.enabledRefs(profileId).map(integrationKey));
      const checks = await setupChecks(loaded);
      const installed = await Promise.all([
        ...loaded.integrations.map(async (integration) => {
          const { kind, id, name, description } = integration;
          const ref = { kind, id };

          return {
            ref,
            name,
            ...(description === undefined ? {} : { description }),
            enabled: enabled.has(integrationKey(ref)),
            needsSetup: await checks.file(integration),
          };
        }),
        ...Array.from(loaded.mcpServers, ([id, server]) => {
          const ref = { kind: "mcp" as const, name: id };
          const starter = getStarter(id);

          return {
            ref,
            name: starter?.kind === "mcp" ? starter.name : id,
            ...(server.description === undefined ? {} : { description: server.description }),
            enabled: enabled.has(integrationKey(ref)),
            needsSetup: checks.mcp(id, server),
          };
        }),
      ]);
      const installedKeys = new Set(installed.map(({ ref }) => integrationKey(ref)));

      return {
        installed,
        starters: starters.map((starter) => {
          const description =
            starter.kind === "mcp" ? starter.server.description : starter.description;
          const requiredConfigKeys = starterConfigKeys(starter);

          return {
            id: starter.id,
            kind: starter.kind,
            name: starter.name,
            ...(description === undefined ? {} : { description }),
            ...(requiredConfigKeys.length === 0 ? {} : { requiredConfigKeys }),
            installed: installedKeys.has(integrationKey(starterRef(starter))),
          };
        }),
      };
    },
    async install({ profileId }, { starterId, config }) {
      const { loaded, ref } = await integrations.installStarter(starterId, config, profileId);

      return setupStatus(loaded, ref);
    },
    async setEnabled(run, { ref, enabled, profileId = run.profileId }) {
      requireProfile(registry, profileId);

      const loaded = await integrations.setEnabled(ref, profileId, enabled);

      return setupStatus(loaded, ref);
    },
    async prepareSetup({ profileId }, { ref }) {
      const prepared = await integrations.prepareSetup(ref, profileId);
      const key = integrationKey(ref);

      switch (prepared.kind) {
        case "ready":
          return setupStatus(prepared.loaded, ref);
        case "disabled":
          throw new RpcError(
            400,
            `${key} is installed, but disabled in this profile. Call set_integration_enabled first, then call request_setup again.`,
          );
        case "pending-elsewhere":
          throw new RpcError(
            409,
            `${key} is pending in another profile's active turn. Try again after that turn finishes.`,
          );
        case "missing":
          break;
        default: {
          const exhaustive: never = prepared;

          return exhaustive;
        }
      }

      if (prepared.issues.length > 0) {
        const detail = prepared.issues.map((issue) => `${issue.file}: ${issue.message}`).join("; ");

        throw new RpcError(400, `${key} has manifest errors: ${detail}`);
      }

      const relPath = integrationEntryPath(ref);
      const profile = registry.get(profileId);

      if (profile !== undefined && (await pathExists(join(profile.dir, relPath)))) {
        throw new RpcError(
          400,
          `${key} is in the profile directory (${join(profile.dir, relPath)}) instead of the integrations directory (${integrations.dir}). Move it to ${join(integrations.dir, relPath)}, run validate_profile, then call request_setup again.`,
        );
      }

      const starter = starters.find((item) => integrationKey(starterRef(item)) === key);

      if (starter !== undefined) {
        throw new RpcError(
          400,
          `${key} is not installed yet. Call install_starter with starterId "${starter.id}" first, then call request_setup again.`,
        );
      }

      const expectedFile =
        ref.kind === "mcp"
          ? join(integrations.dir, relPath)
          : join(integrations.dir, relPath, integrationsLayout.integrationManifest);

      throw new RpcError(
        404,
        `No integration ${key} found in ${integrations.dir}. Write ${expectedFile}, run validate_profile, then call request_setup again.`,
      );
    },
  };
}
