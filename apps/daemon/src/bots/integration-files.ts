import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationsLayout,
  RpcError,
  mcpServerPath,
  integrationConfigSchema,
  type IntegrationConfig,
  type EntryName,
  type McpServer,
} from "@tetherbox/core";
import {
  isMissing,
  jsonFileContent,
  readContainedJson,
  writeFileAtomically,
} from "../file-store.ts";

export function readIntegrationJson(root: string, path: string): Promise<unknown> {
  return readContainedJson(root, path);
}

export async function readIntegrationConfig(dir: string): Promise<IntegrationConfig> {
  try {
    return integrationConfigSchema.parse(
      await readIntegrationJson(dir, join(dir, integrationsLayout.config)),
    );
  } catch (error) {
    if (isMissing(error)) {
      return {};
    }

    throw error;
  }
}

export async function writeIntegrationConfig(
  dir: string,
  config: IntegrationConfig,
): Promise<void> {
  await writeFileAtomically(join(dir, integrationsLayout.config), jsonFileContent(config));
}

export async function writeMcpServer(
  dir: string,
  name: EntryName,
  server: McpServer,
): Promise<void> {
  await managedSubdir(dir, integrationsLayout.mcpDir);
  await writeFileAtomically(join(dir, mcpServerPath(name)), jsonFileContent(server));
}

export async function managedSubdir(root: string, name: string): Promise<string> {
  const dir = join(root, name);

  await mkdir(dir, { recursive: true });

  if ((await realpath(dir)) !== join(await realpath(root), name)) {
    throw new RpcError(409, `${dir} must be a directory inside ${root}`);
  }

  return dir;
}

export function describeConfigErrors(starterId: string, errors: Record<string, string>): string {
  return Object.entries(errors)
    .map(([key, message]) => `${starterId}.${key}: ${message}`)
    .join("; ");
}
