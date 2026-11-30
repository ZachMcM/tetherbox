import { cp, lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  integrationKindDirs,
  integrationPath,
  mcpServerPath,
  parseIntegrationConfig,
  profileLayout,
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
import {
  profileConfigLock,
  profileSubdir,
  writeMcpServerFile,
  writeProfileConfigFile,
} from "./files.ts";
import { describe, readProfileConfigFile } from "./registry.ts";

const SKIPPED_NAMES = new Set([".git", "node_modules"]);

export type AddStarterOutcome =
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

/**
 * Starters are the templates Tetherbox ships. Adding one writes a self-describing integration (or
 * an `mcp/<id>.json` server file) into the profile, which owns it from then on.
 */
export class Starters {
  readonly #onAdded: (starter: Starter) => Promise<void>;

  constructor({ onAdded }: { onAdded: (starter: Starter) => Promise<void> }) {
    this.#onAdded = onAdded;
  }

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

  /** The caller reloads the profile afterwards. */
  async add({
    profileDir,
    starterId,
    config,
  }: {
    profileDir: string;
    starterId: string;
    config: Readonly<Record<string, string>>;
  }): Promise<AddStarterOutcome> {
    const starter = this.get(starterId);
    const outcome =
      starter.kind === "mcp"
        ? await this.#addMcpServer(profileDir, starter, config)
        : await this.#addIntegration(profileDir, starter, config);

    if (outcome.ok) {
      await this.#onAdded(starter);
    }

    return outcome;
  }

  async #addMcpServer(
    profileDir: string,
    starter: McpStarter,
    config: Readonly<Record<string, string>>,
  ): Promise<AddStarterOutcome> {
    if (await pathExists(join(profileDir, mcpServerPath(starter.id)))) {
      throw new RpcError(409, `this profile already has an MCP server named "${starter.id}"`);
    }

    const resolved = resolveMcpStarterServer(starter, config);

    if (!resolved.ok) {
      return { ok: false, starter, errors: resolved.errors };
    }

    await writeMcpServerFile(profileDir, starter.id, resolved.server);

    return { ok: true, starter };
  }

  #addIntegration(
    profileDir: string,
    starter: Integration,
    config: Readonly<Record<string, string>>,
  ): Promise<AddStarterOutcome> {
    return profileConfigLock.withLock(profileDir, async () => {
      const destination = join(profileDir, integrationPath(starter));

      if (await pathExists(destination)) {
        throw new RpcError(409, `"${starter.id}" already exists in this profile; remove it first`);
      }

      const profileConfig = await readProfileConfigFile(profileDir).catch((error: unknown) => {
        throw new RpcError(400, describe(error));
      });
      const parsed = parseIntegrationConfig(starter, {
        ...profileConfig.integrationConfig[starter.id],
        ...config,
      });

      if (!parsed.ok) {
        return { ok: false, starter, errors: parsed.errors };
      }

      const parent = await profileSubdir(profileDir, integrationKindDirs[starter.kind]);
      const staging = await mkdtemp(join(profileDir, ".starter-"));
      const staged = join(staging, starter.id);

      try {
        await cp(join(templatesDir, integrationPath(starter)), staged, {
          recursive: true,
          verbatimSymlinks: true,
          filter: isCopied,
        });
        await writeFileAtomically(
          join(staged, profileLayout.integrationManifest),
          manifestOf(starter),
        );
        await rename(staged, join(parent, starter.id));
      } finally {
        await rm(staging, { recursive: true, force: true });
      }

      if (starter.configFields.length > 0) {
        try {
          await writeProfileConfigFile(profileDir, {
            integrationConfig: { ...profileConfig.integrationConfig, [starter.id]: parsed.values },
          });
        } catch (error) {
          await rm(destination, { recursive: true, force: true });
          throw error;
        }
      }

      return { ok: true, starter };
    });
  }
}
