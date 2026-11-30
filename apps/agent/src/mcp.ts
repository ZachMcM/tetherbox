import { readdir, readFile } from "node:fs/promises";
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
  profileLayout,
  type ModuleContext,
} from "@tetherbox/core";

async function readJsonFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return undefined;
  }
}

async function loadProfileMcpServers(profileDir: string): Promise<LoadedMcpConfig> {
  const dir = join(profileDir, profileLayout.mcpDir);
  const servers: McpServerEntry[] = [];
  const errors: string[] = [];
  let files: string[];

  try {
    files = await readdir(dir);
  } catch {
    return { servers, errors };
  }

  for (const file of files.filter((entry) => entry.endsWith(".json"))) {
    const path = join(dir, file);
    const name = entryNameSchema.safeParse(file.slice(0, -".json".length));
    const server = mcpServerSchema.safeParse(await readJsonFile(path));

    if (!name.success || !server.success) {
      errors.push(`${path} is not a valid MCP server file`);
      continue;
    }

    servers.push({
      name: name.data,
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
export async function createProfileMcpExtensions(
  profileDir: string,
  fetchWithSecret: ModuleContext["fetchWithSecret"],
): Promise<ExtensionFactory[]> {
  const config = await loadProfileMcpServers(profileDir);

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
          fetch: (input, init) => fetchWithSecret(secretKey, input, init),
        });
      },
    }),
  ];
}
