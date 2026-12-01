import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationKey,
  integrationKindDirs,
  integrationsLayout,
  mcpClientSecretKeys,
  mcpSecretKey,
  parseIntegrationConfig,
  RpcError,
  type IntegrationHandlers,
  type IntegrationsResponse,
  type IntegrationRef,
} from "@tetherbox/core";
import { dropStaleMcpCredentials } from "../../../credentials/mcp-logins.ts";
import { checkConnection } from "../../../profiles/connection-check.ts";
import { describeConfigErrors, managedSubdir } from "../../../profiles/files.ts";
import {
  readIntegrationConfig,
  writeIntegrationConfig,
  writeMcpServer,
} from "../../../profiles/integration-files.ts";
import { toIntegrationSummary } from "../../../profiles/starters.ts";
import { requireProfile } from "./require-profile.ts";
import type { AppHandlerDeps } from "./index.ts";

type Loaded = ReturnType<AppHandlerDeps["integrations"]["current"]>;

function requireIntegration(loaded: Loaded, ref: Exclude<IntegrationRef, { kind: "mcp" }>) {
  const integration = loaded.integrations.find(
    (item) => item.kind === ref.kind && item.id === ref.id,
  );

  if (integration === undefined) {
    throw new RpcError(404, "No integration " + integrationKey(ref));
  }

  return integration;
}

export function createIntegrationHandlers({
  integrations,
  starters,
  registry,
  db,
  agentRunner,
  cliInstalls,
  secrets,
  oauth,
}: AppHandlerDeps): IntegrationHandlers {
  const dir = integrations.dir;
  const enabledProfiles = (ref: IntegrationRef) =>
    db.profileIntegrations.enabledProfiles(integrationKey(ref));

  function response(loaded: Loaded): IntegrationsResponse {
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
      const updated = await integrations.change("Install " + starterId, async () => {
        const starter = starters.get(starterId);
        const currentConfig = starter.kind === "mcp" ? {} : await readIntegrationConfig(dir);
        const outcome = await starters.add({ dir, starterId, currentConfig, config });

        if (!outcome.ok) {
          throw new RpcError(400, describeConfigErrors(starterId, outcome.errors));
        }
      });

      await cliInstalls.startIfMissing(starterId);

      return response(updated);
    },
    async saveMcp(name, server) {
      const updated = await integrations.change("Save MCP " + name, async () => {
        await writeMcpServer(dir, name, server);
      });

      await dropStaleMcpCredentials({ oauth, secrets, mcpServers: new Map([[name, server]]) });

      return response(updated);
    },
    async remove(ref) {
      const name = ref.kind === "mcp" ? ref.name : ref.id;
      const updated = await integrations.change("Remove " + name, async (loaded) => {
        if (ref.kind === "mcp" && !loaded.mcpServers.has(ref.name)) {
          throw new RpcError(404, "No integration " + integrationKey(ref));
        }

        if (ref.kind !== "mcp") {
          requireIntegration(loaded, ref);
        }

        const config = await readIntegrationConfig(dir);

        if (Object.hasOwn(config, name)) {
          const { [name]: _removed, ...rest } = config;

          await writeIntegrationConfig(dir, rest);
        }

        if (ref.kind === "mcp") {
          await rm(join(await managedSubdir(dir, integrationsLayout.mcpDir), ref.name + ".json"), {
            force: true,
          });
        } else {
          await rm(join(await managedSubdir(dir, integrationKindDirs[ref.kind]), ref.id), {
            recursive: true,
            force: true,
          });
        }

        db.profileIntegrations.remove(integrationKey(ref));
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
        await integrations.change("Update " + ref.id + " config", async (loaded) => {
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
      if (ref.kind === "mcp") {
        throw new RpcError(400, "MCP servers have no connection check");
      }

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
