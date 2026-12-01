import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationKey,
  integrationKindDirs,
  integrationsLayout,
  mcpClientSecretKeys,
  mcpSecretKey,
  mcpServerPath,
  parseIntegrationConfig,
  RpcError,
  type IntegrationHandlers,
  type IntegrationsResponse,
  type IntegrationRef,
  type FileIntegrationRef,
} from "@tetherbox/core";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import type { CliInstallJobs } from "../../../clis/install-jobs.ts";
import { dropStaleMcpCredentials } from "../../../credentials/mcp-logins.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { ProfileIntegrationTable } from "../../../db/profile-integrations.ts";
import { pathExists } from "../../../file-store.ts";
import { checkConnection } from "../../../profiles/connection-check.ts";
import {
  describeConfigErrors,
  managedSubdir,
  readIntegrationConfig,
  writeIntegrationConfig,
  writeMcpServer,
} from "../../../profiles/integration-files.ts";
import type { IntegrationRegistry, LoadedIntegrations } from "../../../profiles/integrations.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { installStarter, toIntegrationSummary } from "../../../profiles/starters.ts";
import { requireProfile } from "./require-profile.ts";

function requireIntegration(loaded: LoadedIntegrations, ref: FileIntegrationRef) {
  const integration = loaded.integrations.find(
    (item) => item.kind === ref.kind && item.id === ref.id,
  );

  if (integration === undefined) {
    throw new RpcError(404, `No integration ${integrationKey(ref)}`);
  }

  return integration;
}

export function createIntegrationHandlers({
  integrations,
  registry,
  profileIntegrations,
  agentRunner,
  cliInstalls,
  secrets,
  oauth,
}: {
  integrations: IntegrationRegistry;
  registry: ProfileRegistry;
  profileIntegrations: ProfileIntegrationTable;
  agentRunner: AgentProcessRunner;
  cliInstalls: CliInstallJobs;
  secrets: SecretStore;
  oauth: OAuthStore;
}): IntegrationHandlers {
  const dir = integrations.dir;
  const enabledProfiles = (ref: IntegrationRef) =>
    profileIntegrations.enabledProfiles(integrationKey(ref));

  function response(loaded: LoadedIntegrations): IntegrationsResponse {
    return {
      integrations: [
        ...loaded.integrations.map((entry) => ({
          kind: entry.kind,
          integration: toIntegrationSummary(entry),
          enabledProfileIds: enabledProfiles(entry),
        })),
        ...Array.from(loaded.mcpServers, ([name, server]) => ({
          kind: "mcp" as const,
          name,
          server,
          enabledProfileIds: enabledProfiles({ kind: "mcp", name }),
        })),
      ],
      config: loaded.config,
      issues: loaded.issues,
    };
  }

  return {
    async list() {
      return response(await integrations.reload());
    },
    async install(starterId, { config }) {
      const updated = await integrations.change(`Install ${starterId}`, async () => {
        const outcome = await installStarter({ dir, starterId, config });

        if (!outcome.ok) {
          throw new RpcError(400, describeConfigErrors(starterId, outcome.errors));
        }

        profileIntegrations.enableEverywhere(integrationKey(outcome.ref));
      });

      await cliInstalls.startIfMissing(starterId);

      return response(updated);
    },
    async saveMcp(name, server) {
      const updated = await integrations.change(`Save MCP ${name}`, async () => {
        const isNew = !(await pathExists(join(dir, mcpServerPath(name))));

        await writeMcpServer(dir, name, server);
        if (isNew) {
          profileIntegrations.enableEverywhere(integrationKey({ kind: "mcp", name }));
        }
      });

      await dropStaleMcpCredentials({ oauth, secrets, mcpServers: new Map([[name, server]]) });

      return response(updated);
    },
    async remove(ref) {
      const name = ref.kind === "mcp" ? ref.name : ref.id;
      const updated = await integrations.change(`Remove ${name}`, async (loaded) => {
        if (ref.kind === "mcp") {
          if (!loaded.mcpServers.has(ref.name)) {
            throw new RpcError(404, `No integration ${integrationKey(ref)}`);
          }

          await managedSubdir(dir, integrationsLayout.mcpDir);
          await rm(join(dir, mcpServerPath(ref.name)), { force: true });
        } else {
          requireIntegration(loaded, ref);

          const parent = await managedSubdir(dir, integrationKindDirs[ref.kind]);
          const config = await readIntegrationConfig(dir);
          const sharesConfig = loaded.integrations.some(
            (item) => item.id === ref.id && item.kind !== ref.kind,
          );

          if (!sharesConfig && Object.hasOwn(config, ref.id)) {
            const { [ref.id]: _removed, ...rest } = config;

            await writeIntegrationConfig(dir, rest);
          }

          await rm(join(parent, ref.id), { recursive: true, force: true });
        }

        profileIntegrations.remove(integrationKey(ref));
      });

      if (ref.kind === "mcp") {
        const key = mcpSecretKey(ref.name);
        const { clientId, clientSecret } = mcpClientSecretKeys(ref.name);

        await oauth.logout(key);
        if ((await secrets.get(key))?.binding.kind === "proxy") {
          await secrets.delete(key);
        }

        for (const clientKey of [clientId, clientSecret]) {
          if ((await secrets.get(clientKey))?.binding.kind === "mcp-client") {
            await secrets.delete(clientKey);
          }
        }
      }

      return response(updated);
    },
    async saveConfig(ref, { config }) {
      return response(
        await integrations.change(`Update ${ref.id} config`, async (loaded) => {
          const parsed = parseIntegrationConfig(requireIntegration(loaded, ref), config);

          if (!parsed.ok) {
            throw new RpcError(400, describeConfigErrors(ref.id, parsed.errors));
          }

          await writeIntegrationConfig(dir, {
            ...(await readIntegrationConfig(dir)),
            [ref.id]: parsed.values,
          });
        }),
      );
    },
    async check(ref, input) {
      return checkConnection({
        integration: requireIntegration(await integrations.reload(), ref),
        input,
        runner: agentRunner,
      });
    },
    async setEnabled(ref, profileId, enabled) {
      requireProfile(registry, profileId);

      return response(await integrations.setEnabled(ref, profileId, enabled));
    },
  };
}
