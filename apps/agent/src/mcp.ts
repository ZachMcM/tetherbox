import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  createMcpExtension,
  createToolSearchExtension,
  type ExtensionFactory,
  type LoadedMcpConfig,
  type McpServerEntry,
} from "@earendil-works/pi-coding-agent";
import { StreamableHttpTransport } from "@earendil-works/pi-mcp";
import {
  entryNameSchema,
  mcpSecretKey,
  mcpServerSchema,
  mcpServerPath,
  type TurnInput,
  type ModuleContext,
} from "@tetherbox/core";

async function readJsonFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return undefined;
  }
}

async function loadMcpServers({
  integrationsDir,
  enabledIntegrations,
}: Pick<TurnInput, "integrationsDir" | "enabledIntegrations">): Promise<LoadedMcpConfig> {
  const servers: McpServerEntry[] = [];
  const errors: string[] = [];

  for (const ref of enabledIntegrations) {
    if (ref.kind !== "mcp") continue;
    const path = join(integrationsDir, mcpServerPath(ref.name));
    const server = mcpServerSchema.safeParse(await readJsonFile(path));

    if (!server.success) {
      errors.push(`${path} is not a valid MCP server file`);
      continue;
    }

    servers.push({
      name: ref.name,
      source: path,
      scope: "extension",
      config: {
        url: server.data.url,
        exposure: server.data.exposure,
        ...(server.data.description !== undefined && { description: server.data.description }),
        ...(server.data.toolExposure !== undefined && { toolExposure: server.data.toolExposure }),
      },
    });
  }

  return { servers, errors };
}

/**
 * Connects the profile's remote MCP servers through the daemon's secret proxy, which injects the
 * profile's OAuth token for each server so the token never reaches this process.
 */
export async function createMcpExtensions(
  input: Pick<TurnInput, "integrationsDir" | "enabledIntegrations">,
  fetchWithSecret: ModuleContext["fetchWithSecret"],
): Promise<ExtensionFactory[]> {
  const config = await loadMcpServers(input);

  return [
    createToolSearchExtension(),
    createMcpExtension({
      loadConfig: () => config,
      createTransport(entry) {
        if (!("url" in entry.config) || entry.config.url === undefined) {
          throw new Error(`MCP server ${entry.name} has no URL`);
        }

        const secretKey = mcpSecretKey(entryNameSchema.parse(entry.name));

        return new StreamableHttpTransport({
          url: entry.config.url,
          fetch: (request, init) => fetchWithSecret(secretKey, request, init),
        });
      },
    }),
  ];
}
