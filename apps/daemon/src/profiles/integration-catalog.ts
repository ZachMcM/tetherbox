import { createHash, type Hash } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  RpcError,
  integrationPath,
  type ProfileIssue,
  type Integration,
  type IntegrationCli,
  type IntegrationCliAuth,
  type IntegrationSource,
  type IntegrationSummary,
} from "@tetherbox/core";
import { builtinIntegrations, getBuiltinIntegration, templatesDir } from "@tetherbox/starters";
import { z } from "zod";
import { isMissing } from "../file-store.ts";
import { commitAll, initRepo } from "./git-repo.ts";
import { describe, loadIntegrationDirs, type LoadedProfile } from "./registry.ts";

const SKIPPED_NAMES = new Set([".git", "node_modules"]);

export const LIBRARY_DIR_NAME = "library";
export const SYNC_STATE_FILE_NAME = "integration-sync.json";

export const syncStateSchema = z.object({
  seen: z.record(z.string(), z.record(z.string(), z.string())),
  removed: z.array(z.string()),
});

type SyncState = z.infer<typeof syncStateSchema>;

const EMPTY_SYNC_STATE: SyncState = { seen: {}, removed: [] };

function withSeen(
  state: SyncState,
  profileId: string,
  seen: Readonly<Record<string, string>>,
): SyncState {
  return { ...state, seen: { ...state.seen, [profileId]: { ...state.seen[profileId], ...seen } } };
}

type CatalogIntegration = Integration & { readonly source: IntegrationSource };

interface CliAuthIntegration {
  readonly integrationId: string;
  readonly cli: IntegrationCli & { readonly auth: IntegrationCliAuth };
}

async function isCopied(path: string): Promise<boolean> {
  if (SKIPPED_NAMES.has(basename(path))) {
    return false;
  }

  const stats = await lstat(path);

  return stats.isFile() || stats.isDirectory() || stats.isSymbolicLink();
}

async function addDirToHash(hash: Hash, dir: string, prefix: string): Promise<void> {
  const entries = (await readdir(dir, { withFileTypes: true }))
    .filter((entry) => !SKIPPED_NAMES.has(entry.name))
    .toSorted((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const path = join(dir, entry.name);
    const name = `${prefix}${entry.name}`;

    if (entry.isDirectory()) {
      await addDirToHash(hash, path, `${name}/`);
    } else if (entry.isSymbolicLink()) {
      hash.update(`link\0${name}\0${await readlink(path)}\0`);
    } else if (entry.isFile()) {
      hash
        .update(`file\0${name}\0`)
        .update(await readFile(path))
        .update("\0");
    }
  }
}

export async function hashDir(dir: string): Promise<string> {
  const hash = createHash("sha256");

  await addDirToHash(hash, dir, "");

  return hash.digest("hex");
}

export class IntegrationCatalog {
  readonly #libraryDir: string;
  readonly #stagingDir: string;
  readonly #syncStatePath: string;
  #library = new Map<string, Integration>();
  #libraryHashes = new Map<string, string>();
  #syncState: SyncState = EMPTY_SYNC_STATE;
  #queue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.#libraryDir = join(dataDir, LIBRARY_DIR_NAME);
    this.#stagingDir = join(dataDir, "library-staging");
    this.#syncStatePath = join(dataDir, SYNC_STATE_FILE_NAME);
  }

  #serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(task, task);

    this.#queue = next.then(
      () => undefined,
      () => undefined,
    );

    return next;
  }

  async #readSyncState(): Promise<SyncState> {
    try {
      return syncStateSchema.parse(JSON.parse(await readFile(this.#syncStatePath, "utf8")));
    } catch (error) {
      if (isMissing(error)) {
        return EMPTY_SYNC_STATE;
      }

      throw error;
    }
  }

  async #saveSyncState(update: (state: SyncState) => SyncState): Promise<void> {
    const merged = update(await this.#readSyncState().catch(() => EMPTY_SYNC_STATE));
    const tempPath = `${this.#syncStatePath}.${process.pid}.tmp`;

    await writeFile(tempPath, `${JSON.stringify(merged, null, 2)}\n`);
    await rename(tempPath, this.#syncStatePath);
    this.#syncState = merged;
  }

  load(): Promise<ProfileIssue[]> {
    return this.#serialize(async () => {
      await mkdir(this.#libraryDir, { recursive: true });
      await initRepo(this.#libraryDir);

      const issues: ProfileIssue[] = [];
      const loaded = await loadIntegrationDirs({
        root: this.#libraryDir,
        issues,
        skip: (id) => getBuiltinIntegration(id) !== undefined,
      });

      this.#library = new Map(loaded.map((integration) => [integration.id, integration]));
      this.#libraryHashes = new Map();

      for (const integration of loaded) {
        this.#libraryHashes.set(
          integration.id,
          await hashDir(join(this.#libraryDir, integrationPath(integration))),
        );
      }

      try {
        this.#syncState = await this.#readSyncState();
      } catch (error) {
        this.#syncState = EMPTY_SYNC_STATE;
        issues.push({
          file: this.#syncStatePath,
          message: `resetting library sync state: ${describe(error)}`,
        });
      }

      return issues;
    });
  }

  async #copyToLibrary(source: string, integration: Integration): Promise<void> {
    const staging = join(this.#stagingDir, integrationPath(integration));
    const destination = join(this.#libraryDir, integrationPath(integration));

    try {
      await rm(staging, { recursive: true, force: true });
      await cp(source, staging, { recursive: true, verbatimSymlinks: true, filter: isCopied });
      await rm(destination, { recursive: true, force: true });
      await mkdir(dirname(destination), { recursive: true });
      await rename(staging, destination);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  sync(profile: LoadedProfile): Promise<ProfileIssue[]> {
    return this.#serialize(async () => {
      const issues: ProfileIssue[] = [];
      const seen: Record<string, string> = {};
      const restored: string[] = [];

      for (const integration of profile.authoredIntegrations) {
        const source = join(profile.dir, integrationPath(integration));

        if (getBuiltinIntegration(integration.id) !== undefined) {
          issues.push({
            file: source,
            message: `"${integration.id}" is a built-in integration id; rename this ${integration.kind} to share it with other profiles`,
          });
          continue;
        }

        const existing = this.#library.get(integration.id);

        if (existing !== undefined && existing.kind !== integration.kind) {
          issues.push({
            file: source,
            message: `the library already has a ${existing.kind} named "${integration.id}"; rename this ${integration.kind} to share it with other profiles`,
          });
          continue;
        }

        try {
          const contentHash = await hashDir(source);
          const removed = this.#syncState.removed.includes(integration.id);
          const seenHash = this.#syncState.seen[profile.id]?.[integration.id];

          if (seenHash === undefined && existing !== undefined) {
            seen[integration.id] = contentHash;
            continue;
          }

          if (seenHash === contentHash && (existing !== undefined || removed)) {
            continue;
          }

          await this.#copyToLibrary(source, integration);
          this.#library.set(integration.id, integration);
          this.#libraryHashes.set(integration.id, contentHash);
          seen[integration.id] = contentHash;

          if (removed) {
            restored.push(integration.id);
          }
        } catch (error) {
          issues.push({
            file: source,
            message: `could not copy into the integration library: ${describe(error)}`,
          });
        }
      }

      if (Object.keys(seen).length === 0) {
        return issues;
      }

      try {
        await commitAll(this.#libraryDir, `Sync from profile ${profile.id}`);
        await this.#saveSyncState((state) => ({
          ...withSeen(state, profile.id, seen),
          removed: state.removed.filter((id) => !restored.includes(id)),
        }));
      } catch (error) {
        issues.push({
          file: this.#libraryDir,
          message: `could not record the integration library sync: ${describe(error)}`,
        });
      }

      return issues;
    });
  }

  all(): CatalogIntegration[] {
    return [
      ...builtinIntegrations.map((integration) => ({ ...integration, source: "builtin" as const })),
      ...[...this.#library.values()]
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map((integration) => ({ ...integration, source: "agent" as const })),
    ];
  }

  get(id: string): CatalogIntegration | undefined {
    const builtin = getBuiltinIntegration(id);

    if (builtin !== undefined) {
      return { ...builtin, source: "builtin" };
    }

    const library = this.#library.get(id);

    return library === undefined ? undefined : { ...library, source: "agent" };
  }

  resolve(ids: readonly string[]): CatalogIntegration[] {
    return [...new Set(ids)].map((id) => {
      const integration = this.get(id);

      if (integration === undefined) {
        throw new RpcError(400, `unknown integration "${id}"`);
      }

      return integration;
    });
  }

  enabledIds(profile: LoadedProfile): string[] {
    const sharedAuthoredIds = profile.authoredIntegrations
      .filter((integration) => this.#library.get(integration.id)?.kind === integration.kind)
      .map((integration) => integration.id);

    return [...new Set([...profile.config.integrations, ...sharedAuthoredIds])].filter(
      (id) => this.get(id) !== undefined,
    );
  }

  getCliAuth(id: string): CliAuthIntegration | undefined {
    const cli = this.get(id)?.cli;

    return cli?.auth === undefined
      ? undefined
      : { integrationId: id, cli: { ...cli, auth: cli.auth } };
  }

  copyInto({
    profileId,
    profileDir,
    integration,
  }: {
    profileId: string;
    profileDir: string;
    integration: CatalogIntegration;
  }): Promise<void> {
    const path = integrationPath(integration);
    const destination = join(profileDir, path);

    if (integration.source === "builtin") {
      return cp(join(templatesDir, path), destination, { recursive: true });
    }

    return this.#serialize(async () => {
      await rm(destination, { recursive: true, force: true });
      await cp(join(this.#libraryDir, path), destination, {
        recursive: true,
        verbatimSymlinks: true,
      });

      const contentHash = await hashDir(destination);

      await this.#saveSyncState((state) =>
        withSeen(state, profileId, { [integration.id]: contentHash }),
      );
    });
  }

  async updatesFor(profile: LoadedProfile): Promise<string[]> {
    const updates: string[] = [];

    for (const id of this.enabledIds(profile)) {
      const integration = this.#library.get(id);
      const seenHash = this.#syncState.seen[profile.id]?.[id];

      if (
        integration === undefined ||
        seenHash === undefined ||
        seenHash === this.#libraryHashes.get(id)
      ) {
        continue;
      }

      try {
        if ((await hashDir(join(profile.dir, integrationPath(integration)))) === seenHash) {
          updates.push(id);
        }
      } catch (error) {
        if (!isMissing(error)) {
          throw error;
        }
      }
    }

    return updates;
  }

  updateProfileCopy({
    profile,
    integrationId,
  }: {
    profile: LoadedProfile;
    integrationId: string;
  }): Promise<void> {
    const integration = this.get(integrationId);

    if (integration?.source !== "agent" || !this.enabledIds(profile).includes(integrationId)) {
      throw new RpcError(
        400,
        `"${integrationId}" is not a library integration enabled in this profile`,
      );
    }

    return this.copyInto({ profileId: profile.id, profileDir: profile.dir, integration });
  }

  remove(integrationId: string): Promise<void> {
    return this.#serialize(async () => {
      const integration = this.#library.get(integrationId);

      if (integration === undefined) {
        throw new RpcError(404, `"${integrationId}" is not in the integration library`);
      }

      await rm(join(this.#libraryDir, integrationPath(integration)), {
        recursive: true,
        force: true,
      });
      await commitAll(this.#libraryDir, `Remove ${integrationId}`);
      this.#library.delete(integrationId);
      this.#libraryHashes.delete(integrationId);
      await this.#saveSyncState((state) => ({
        ...state,
        removed: state.removed.includes(integrationId)
          ? state.removed
          : [...state.removed, integrationId],
      }));
    });
  }

  summaries(): IntegrationSummary[] {
    return this.all().map(({ cli, connectionCheck, ...integration }) => ({
      ...integration,
      ...(cli !== undefined
        ? { cli: { binary: cli.binary, hasAuth: cli.auth !== undefined } }
        : {}),
      hasConnectionCheck: connectionCheck !== undefined,
    }));
  }
}
