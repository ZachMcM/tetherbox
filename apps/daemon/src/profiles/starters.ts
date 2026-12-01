import { cp, lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  integrationKindDirs,
  integrationPath,
  mcpServerPath,
  parseIntegrationConfig,
  integrationsLayout,
  resolveMcpStarterServer,
  RpcError,
  type Integration,
  type IntegrationRef,
  type IntegrationSummary,
  type McpStarter,
  type Starter,
  type StarterSummary,
} from "@tetherbox/core";
import { getStarter, starters, templatesDir } from "@tetherbox/starters";
import { jsonFileContent, pathExists, writeFileAtomically } from "../file-store.ts";
import {
  describeConfigErrors,
  managedSubdir,
  readIntegrationConfig,
  writeIntegrationConfig,
  writeMcpServer,
} from "./integration-files.ts";

const SKIPPED_NAMES = new Set([".git", "node_modules"]);

async function isCopied(path: string): Promise<boolean> {
  if (SKIPPED_NAMES.has(basename(path))) {
    return false;
  }

  const stats = await lstat(path);

  return stats.isFile() || stats.isDirectory() || stats.isSymbolicLink();
}

export function toIntegrationSummary({
  cli,
  connectionCheck,
  ...integration
}: Integration): IntegrationSummary {
  return {
    ...integration,
    ...(cli !== undefined ? { cli: { binary: cli.binary, hasAuth: cli.auth !== undefined } } : {}),
    hasConnectionCheck: connectionCheck !== undefined,
  };
}

function toStarterSummary(starter: Starter): StarterSummary {
  return starter.kind === "mcp" ? starter : toIntegrationSummary(starter);
}

function manifestOf({ id: _id, kind: _kind, ...manifest }: Integration): string {
  return jsonFileContent(manifest);
}

export function listStarterSummaries(): StarterSummary[] {
  return starters.map(toStarterSummary);
}

export function requireStarter(starterId: string): Starter {
  const starter = getStarter(starterId);

  if (starter === undefined) {
    throw new RpcError(404, `unknown starter "${starterId}"`);
  }

  return starter;
}

export function starterRef(starter: Starter): IntegrationRef {
  return starter.kind === "mcp"
    ? { kind: "mcp", name: starter.id }
    : { kind: starter.kind, id: starter.id };
}

export async function installStarter({
  dir,
  starter,
  config,
}: {
  dir: string;
  starter: Starter;
  config: Readonly<Record<string, string>>;
}): Promise<void> {
  return starter.kind === "mcp"
    ? addMcpServer(dir, starter, config)
    : addIntegration(dir, starter, config);
}

async function addMcpServer(
  dir: string,
  starter: McpStarter,
  config: Readonly<Record<string, string>>,
): Promise<void> {
  if (await pathExists(join(dir, mcpServerPath(starter.id)))) {
    throw new RpcError(409, `the VM already has an MCP server named "${starter.id}"`);
  }

  const resolved = resolveMcpStarterServer(starter, config);

  if (!resolved.ok) {
    throw new RpcError(400, describeConfigErrors(starter.id, resolved.errors));
  }

  await writeMcpServer(dir, starter.id, resolved.server);
}

async function addIntegration(
  dir: string,
  starter: Integration,
  config: Readonly<Record<string, string>>,
): Promise<void> {
  const destination = join(dir, integrationPath(starter));

  if (await pathExists(destination)) {
    throw new RpcError(409, `"${starter.id}" already exists on the VM; remove it first`);
  }

  const savedConfig = await readIntegrationConfig(dir);
  const parsed = parseIntegrationConfig(starter, {
    ...savedConfig[starter.id],
    ...config,
  });

  if (!parsed.ok) {
    throw new RpcError(400, describeConfigErrors(starter.id, parsed.errors));
  }

  const parent = await managedSubdir(dir, integrationKindDirs[starter.kind]);
  const staging = await mkdtemp(join(dir, ".starter-"));
  const staged = join(staging, starter.id);

  try {
    await cp(join(templatesDir, integrationPath(starter)), staged, {
      recursive: true,
      verbatimSymlinks: true,
      filter: isCopied,
    });
    await writeFileAtomically(
      join(staged, integrationsLayout.integrationManifest),
      manifestOf(starter),
    );
    await rename(staged, join(parent, starter.id));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }

  if (starter.configFields.length > 0) {
    try {
      await writeIntegrationConfig(dir, { ...savedConfig, [starter.id]: parsed.values });
    } catch (error) {
      await rm(destination, { recursive: true, force: true });
      throw error;
    }
  }
}
