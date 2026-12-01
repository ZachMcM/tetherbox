import { cp, lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  integrationKindDirs,
  integrationPath,
  mcpServerPath,
  parseIntegrationConfig,
  integrationsLayout,
  type IntegrationConfig,
  resolveMcpStarterServer,
  RpcError,
  type Integration,
  type IntegrationSummary,
  type McpStarter,
  type Starter,
  type StarterSummary,
} from "@tetherbox/core";
import { getStarter, starters, templatesDir } from "@tetherbox/starters";
import { jsonFileContent, pathExists, writeFileAtomically } from "../file-store.ts";
import { managedSubdir } from "./files.ts";
import { writeIntegrationConfig, writeMcpServer } from "./integration-files.ts";

const SKIPPED_NAMES = new Set([".git", "node_modules"]);

type InstallStarterOutcome =
  | { readonly ok: true; readonly starter: Starter }
  | { readonly ok: false; readonly starter: Starter; readonly errors: Record<string, string> };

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

export class Starters {
  list(): StarterSummary[] {
    return starters.map(toStarterSummary);
  }

  get(starterId: string): Starter {
    const starter = getStarter(starterId);

    if (starter === undefined) {
      throw new RpcError(404, `unknown starter "${starterId}"`);
    }

    return starter;
  }

  async add({
    dir,
    starterId,
    currentConfig,
    config,
  }: {
    dir: string;
    starterId: string;
    currentConfig: IntegrationConfig;
    config: Readonly<Record<string, string>>;
  }): Promise<InstallStarterOutcome> {
    const starter = this.get(starterId);

    return starter.kind === "mcp"
      ? this.#addMcpServer(dir, starter, config)
      : this.#addIntegration(dir, starter, config, currentConfig);
  }

  async #addMcpServer(
    dir: string,
    starter: McpStarter,
    config: Readonly<Record<string, string>>,
  ): Promise<InstallStarterOutcome> {
    if (await pathExists(join(dir, mcpServerPath(starter.id)))) {
      throw new RpcError(409, `the VM already has an MCP server named "${starter.id}"`);
    }

    const resolved = resolveMcpStarterServer(starter, config);

    if (!resolved.ok) {
      return { ok: false, starter, errors: resolved.errors };
    }

    await writeMcpServer(dir, starter.id, resolved.server);

    return { ok: true, starter };
  }

  async #addIntegration(
    dir: string,
    starter: Integration,
    config: Readonly<Record<string, string>>,
    currentConfig: IntegrationConfig,
  ): Promise<InstallStarterOutcome> {
    const destination = join(dir, integrationPath(starter));

    if (await pathExists(destination)) {
      throw new RpcError(409, `"${starter.id}" already exists on the VM; remove it first`);
    }

    const parsed = parseIntegrationConfig(starter, {
      ...currentConfig[starter.id],
      ...config,
    });

    if (!parsed.ok) {
      return { ok: false, starter, errors: parsed.errors };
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
        await writeIntegrationConfig(dir, { ...currentConfig, [starter.id]: parsed.values });
      } catch (error) {
        await rm(destination, { recursive: true, force: true });
        throw error;
      }
    }

    return { ok: true, starter };
  }
}
