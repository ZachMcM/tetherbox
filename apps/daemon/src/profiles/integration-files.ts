import { constants } from "node:fs";
import { mkdir, readFile, realpath } from "node:fs/promises";
import { join, relative } from "node:path";
import {
  integrationsLayout,
  RpcError,
  mcpServerPath,
  integrationConfigSchema,
  type IntegrationConfig,
  type EntryName,
  type McpServer,
} from "@tetherbox/core";
import { isMissing, jsonFileContent, writeFileAtomically } from "../file-store.ts";

export async function readIntegrationJson(root: string, path: string): Promise<unknown> {
  if ((await realpath(path)) !== join(await realpath(root), relative(root, path))) {
    throw new Error(`${path} must be inside the integrations directory without symlinks`);
  }

  const content = await readFile(path, {
    encoding: "utf8",
    flag: constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  });

  return JSON.parse(content);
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
