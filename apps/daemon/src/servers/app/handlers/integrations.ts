import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationKey,
  integrationKindDirs,
  integrationPath,
  integrationsLayout,
  mcpClientSecretKeys,
  mcpSecretKey,
  mcpServerPath,
  parseIntegrationConfig,
  RpcError,
  type BotIssue,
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
import type { BotIntegrationTable } from "../../../db/bot-integrations.ts";
import type { McpPolicyTable } from "../../../db/mcp-policies.ts";
import { pathExists } from "../../../file-store.ts";
import { checkConnection } from "../../../bots/connection-check.ts";
import {
  describeConfigErrors,
  managedSubdir,
  readIntegrationConfig,
  writeIntegrationConfig,
  writeMcpServer,
} from "../../../bots/integration-files.ts";
import type { IntegrationRegistry, LoadedIntegrations } from "../../../bots/integrations.ts";
import type { BotRegistry } from "../../../bots/registry.ts";
import { toIntegrationSummary } from "../../../bots/starters.ts";
import { requireBot } from "./require-bot.ts";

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
  botIntegrations,
  mcpPolicies,
  agentRunner,
  cliInstalls,
  secrets,
  oauth,
}: {
  integrations: IntegrationRegistry;
  registry: BotRegistry;
  botIntegrations: BotIntegrationTable;
  mcpPolicies: McpPolicyTable;
  agentRunner: AgentProcessRunner;
  cliInstalls: CliInstallJobs;
  secrets: SecretStore;
  oauth: OAuthStore;
}): IntegrationHandlers {
  const dir = integrations.dir;
  const enabledBots = (ref: IntegrationRef) => botIntegrations.enabledBots(integrationKey(ref));

  async function runtimeModuleIssues(loaded: LoadedIntegrations): Promise<BotIssue[]> {
    const result: BotIssue[] = [];

    for (const issue of integrations.moduleIssues()) {
      const file = join(
        dir,
        integrationPath({ kind: "module", id: issue.moduleId }),
        integrationsLayout.moduleEntry,
      );

      switch (issue.kind) {
        case "load_error":
          result.push({ file, message: issue.error });
          break;
        case "missing_secrets": {
          const moduleIntegration = loaded.integrations.find(
            (entry) => entry.kind === "module" && entry.id === issue.moduleId,
          );
          const declaredKeys = new Set(moduleIntegration?.secrets.map((secret) => secret.key));
          const checks = await Promise.all(
            issue.missingSecrets.map(async (key) => ({
              key,
              present:
                declaredKeys.has(key) &&
                ((await secrets.get(key)) !== undefined || (await oauth.has(key))),
            })),
          );
          const stillMissing = checks.filter((check) => !check.present).map((check) => check.key);

          if (stillMissing.length > 0) {
            result.push({
              file,
              message: `missing required secrets: ${stillMissing.join(", ")}`,
            });
          }

          break;
        }
        default: {
          const exhaustive: never = issue;

          return exhaustive;
        }
      }
    }

    return result;
  }

  async function response(loaded: LoadedIntegrations): Promise<IntegrationsResponse> {
    const moduleIssues = await runtimeModuleIssues(loaded);

    return {
      integrations: [
        ...loaded.integrations.map((entry) => ({
          kind: entry.kind,
          integration: toIntegrationSummary(entry),
          enabledBotIds: enabledBots(entry),
        })),
        ...Array.from(loaded.mcpServers, ([name, server]) => ({
          kind: "mcp" as const,
          name,
          server,
          elicitationPolicy: mcpPolicies.get(name),
          enabledBotIds: enabledBots({ kind: "mcp", name }),
        })),
      ],
      config: loaded.config,
      issues: [...loaded.issues, ...moduleIssues],
    };
  }

  return {
    async list() {
      return response(await integrations.reload());
    },
    async install(starterId, { config }) {
      const { loaded } = await integrations.installStarter(starterId, config);

      await cliInstalls.startIfMissing(starterId);

      return response(loaded);
    },
    async saveMcp(name, server) {
      let urlChanged = false;
      const updated = await integrations.change(`Save MCP ${name}`, async (loaded) => {
        const previous = loaded.mcpServers.get(name);
        const isNew = !(await pathExists(join(dir, mcpServerPath(name))));

        urlChanged = previous !== undefined && previous.url !== server.url;
        await writeMcpServer(dir, name, server);
        if (isNew) {
          botIntegrations.setInitialEnablement(integrationKey({ kind: "mcp", name }));
        }
      });

      if (urlChanged) {
        mcpPolicies.delete(name);
      }

      await dropStaleMcpCredentials({ oauth, secrets, mcpServers: new Map([[name, server]]) });

      return response(updated);
    },
    async setMcpElicitationPolicy(name, policy) {
      const loaded = await integrations.reload();

      if (!loaded.mcpServers.has(name)) {
        throw new RpcError(404, `No integration ${integrationKey({ kind: "mcp", name })}`);
      }

      mcpPolicies.set(name, policy);

      return response(loaded);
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

        botIntegrations.remove(integrationKey(ref));
      });

      if (ref.kind === "mcp") {
        mcpPolicies.delete(ref.name);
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
        stores: { secrets, oauth },
      });
    },
    async setEnabled(ref, botId, enabled) {
      requireBot(registry, botId);

      return response(await integrations.setEnabled(ref, botId, enabled));
    },
  };
}
