import { createHash, type Hash } from "node:crypto";
import { cp, lstat, mkdtemp, readdir, readFile, readlink, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  RpcError,
  integrationKindDirs,
  parseIntegrationConfig,
  integrationPath,
  profileLayout,
  type Integration,
  type IntegrationCli,
  type IntegrationCliAuth,
  type IntegrationSource,
  type IntegrationSummary,
  type ProfileId,
} from "@tetherbox/core";
import { builtinIntegrations, getBuiltinIntegration, templatesDir } from "@tetherbox/starters";
import type { IntegrationCopyTable } from "../db/integration-copies.ts";
import type { ProfileTable } from "../db/profiles.ts";
import { isMissing, pathExists, writeFileAtomically } from "../file-store.ts";
import { profileConfigLock, profileSubdir, writeProfileConfigFile } from "./files.ts";
import {
  describe,
  readProfileConfigFile,
  type LoadedProfile,
  type ProfileRegistry,
} from "./registry.ts";

const SKIPPED_NAMES = new Set([".git", "node_modules"]);

export type CatalogIntegration = Integration & {
  readonly catalogId: string;
  readonly source: IntegrationSource;
};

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

async function hashDir(dir: string): Promise<string> {
  const hash = createHash("sha256");

  await addDirToHash(hash, dir, "");

  return hash.digest("hex");
}

async function hashDirIfPresent(dir: string): Promise<string | undefined> {
  try {
    return await hashDir(dir);
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }

    throw error;
  }
}

async function profileDestination(
  profileDir: string,
  integration: Pick<Integration, "id" | "kind">,
): Promise<string> {
  return join(
    await profileSubdir(profileDir, integrationKindDirs[integration.kind]),
    integration.id,
  );
}

async function mcpServerFile(profileDir: string, name: string): Promise<string> {
  return join(await profileSubdir(profileDir, profileLayout.mcpDir), `${name}.json`);
}

function agentCatalogId(profileId: ProfileId, name: string): string {
  return `${profileId}/${name}`;
}

function isSameIntegration(
  a: Pick<Integration, "id" | "kind">,
  b: Pick<Integration, "id" | "kind">,
): boolean {
  return a.id === b.id && a.kind === b.kind;
}

export class IntegrationCatalog {
  readonly #registry: ProfileRegistry;
  readonly #copies: IntegrationCopyTable;
  readonly #records: ProfileTable;
  readonly #onCopied: (integration: CatalogIntegration) => Promise<void>;
  #queue: Promise<void> = Promise.resolve();

  constructor({
    registry,
    copies,
    records,
    onCopied,
  }: {
    registry: ProfileRegistry;
    copies: IntegrationCopyTable;
    records: ProfileTable;
    onCopied: (integration: CatalogIntegration) => Promise<void>;
  }) {
    this.#registry = registry;
    this.#copies = copies;
    this.#records = records;
    this.#onCopied = onCopied;
  }

  #serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(task, task);

    this.#queue = next.then(
      () => undefined,
      () => undefined,
    );

    return next;
  }

  all(): CatalogIntegration[] {
    return [
      ...builtinIntegrations.map((integration) => ({
        ...integration,
        catalogId: integration.id,
        source: { kind: "builtin" as const },
      })),
      ...this.#registry.all().flatMap((profile) => this.#authoredEntries(profile)),
    ];
  }

  #authoredEntries(profile: LoadedProfile): CatalogIntegration[] {
    return profile.authoredIntegrations
      .toSorted((a, b) => a.name.localeCompare(b.name))
      .map((integration) => ({
        ...integration,
        catalogId: agentCatalogId(profile.id, integration.id),
        source: { kind: "agent" as const, profileId: profile.id },
      }));
  }

  get(catalogId: string): CatalogIntegration | undefined {
    return this.all().find((integration) => integration.catalogId === catalogId);
  }

  resolve(catalogIds: readonly string[]): CatalogIntegration[] {
    return [...new Set(catalogIds)].map((catalogId) => {
      const integration = this.get(catalogId);

      if (integration === undefined) {
        throw new RpcError(400, `unknown integration "${catalogId}"`);
      }

      return integration;
    });
  }

  ownedBy(profile: LoadedProfile): CatalogIntegration[] {
    const builtins = profile.config.integrations.flatMap((id) => {
      const integration = getBuiltinIntegration(id);

      return integration === undefined
        ? []
        : [{ ...integration, catalogId: id, source: { kind: "builtin" as const } }];
    });

    return [...builtins, ...this.#authoredEntries(profile)];
  }

  isInAnyProfile(integrationId: string): boolean {
    return this.#registry
      .all()
      .some((profile) => this.ownedBy(profile).some((owned) => owned.id === integrationId));
  }

  enabledIds(profile: LoadedProfile): string[] {
    return this.ownedBy(profile).map((integration) => integration.catalogId);
  }

  has(profile: LoadedProfile, integration: Pick<Integration, "id" | "kind">): boolean {
    return this.ownedBy(profile).some((owned) => isSameIntegration(owned, integration));
  }

  findOwned(profile: LoadedProfile, catalogId: string): CatalogIntegration | undefined {
    const owned = this.ownedBy(profile);
    const direct = owned.find((integration) => integration.catalogId === catalogId);

    if (direct !== undefined) {
      return direct;
    }

    const source = this.get(catalogId);

    if (source === undefined || source.source.kind !== "agent") {
      return undefined;
    }

    const sourceProfileId = source.source.profileId;
    const isCopy = this.#copies
      .listForProfile(profile.id)
      .some(
        (row) =>
          row.sourceProfileId === sourceProfileId &&
          isSameIntegration({ id: row.name, kind: row.kind }, source),
      );

    return isCopy ? owned.find((integration) => isSameIntegration(integration, source)) : undefined;
  }

  getCli(integrationId: string): IntegrationCli | undefined {
    return this.all().find(
      (integration) => integration.id === integrationId && integration.cli !== undefined,
    )?.cli;
  }

  getCliAuth(integrationId: string): CliAuthIntegration | undefined {
    const cli = this.getCli(integrationId);

    return cli?.auth === undefined ? undefined : { integrationId, cli: { ...cli, auth: cli.auth } };
  }

  clis(): (CatalogIntegration & { readonly cli: IntegrationCli })[] {
    const seen = new Set<string>();

    return this.all().flatMap((integration) => {
      if (integration.cli === undefined || seen.has(integration.id)) {
        return [];
      }

      seen.add(integration.id);

      return [{ ...integration, cli: integration.cli }];
    });
  }

  #sourceDir(integration: CatalogIntegration): string | undefined {
    if (integration.source.kind === "builtin") {
      return join(templatesDir, integrationPath(integration));
    }

    const profile = this.#registry.get(integration.source.profileId);

    return profile === undefined ? undefined : join(profile.dir, integrationPath(integration));
  }

  async #copyInto({
    profileId,
    profileDir,
    integration,
  }: {
    profileId: ProfileId;
    profileDir: string;
    integration: CatalogIntegration;
  }): Promise<void> {
    const source = this.#sourceDir(integration);

    if (source === undefined) {
      throw new RpcError(404, `the profile that wrote "${integration.id}" no longer exists`);
    }

    const destination = await profileDestination(profileDir, integration);
    const staging = await mkdtemp(join(profileDir, ".integration-copy-"));
    const staged = join(staging, integration.id);

    try {
      await cp(source, staged, { recursive: true, verbatimSymlinks: true, filter: isCopied });
      await rm(destination, { recursive: true, force: true });
      await rename(staged, destination);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }

    if (integration.mcpServer !== undefined) {
      const serverFile = await mcpServerFile(profileDir, integration.id);

      if (!(await pathExists(serverFile))) {
        await writeFileAtomically(
          serverFile,
          `${JSON.stringify(integration.mcpServer, null, 2)}\n`,
        );
      }
    }

    if (integration.source.kind === "agent") {
      this.#copies.upsert({
        profileId,
        name: integration.id,
        kind: integration.kind,
        sourceProfileId: integration.source.profileId,
        sourceHash: await hashDir(destination),
      });
    }

    await this.#onCopied(integration);
  }

  copyInto(input: {
    profileId: ProfileId;
    profileDir: string;
    integration: CatalogIntegration;
  }): Promise<void> {
    return this.#serialize(() => this.#copyInto(input));
  }

  /** Copies a catalog entry into a loaded profile. The caller reloads the profile afterwards. */
  copyIntegration({
    target,
    integrationId,
  }: {
    target: LoadedProfile;
    integrationId: string;
  }): Promise<CatalogIntegration> {
    return this.#serialize(async () => {
      const integration = this.get(integrationId);

      if (integration === undefined) {
        throw new RpcError(404, `unknown integration "${integrationId}"`);
      }

      if (integration.source.kind === "builtin") {
        throw new RpcError(400, `"${integration.id}" is built in; enable it instead of copying it`);
      }

      if (integration.source.profileId === target.id) {
        throw new RpcError(409, `"${integration.id}" is already in this profile`);
      }

      if (await pathExists(join(target.dir, integrationPath(integration)))) {
        throw new RpcError(
          409,
          `"${integration.id}" already exists in ${this.profileName(target.id)}; remove it first`,
        );
      }

      await this.#copyInto({ profileId: target.id, profileDir: target.dir, integration });

      return integration;
    });
  }

  enableBuiltin({
    target,
    integrationId,
    config,
  }: {
    target: LoadedProfile;
    integrationId: string;
    config: Readonly<Record<string, string>>;
  }): Promise<
    | { ok: true; integration: CatalogIntegration }
    | { ok: false; integration: CatalogIntegration; errors: Record<string, string> }
  > {
    return profileConfigLock.withLock(target.dir, () =>
      this.#serialize(async () => {
        const integration = this.get(integrationId);

        if (integration?.source.kind !== "builtin") {
          throw new RpcError(404, `"${integrationId}" is not a built-in integration`);
        }

        const profileConfig = await readProfileConfigFile(target.dir).catch((error: unknown) => {
          throw new RpcError(400, describe(error));
        });
        const enabled = profileConfig.integrations.includes(integration.id);
        const destination = join(target.dir, integrationPath(integration));

        if (await pathExists(destination)) {
          throw new RpcError(
            409,
            enabled
              ? `"${integration.id}" is already enabled in this profile`
              : `"${integration.id}" already exists in this profile; remove it first`,
          );
        }

        const parsed = parseIntegrationConfig(integration, {
          ...profileConfig.integrationConfig[integration.id],
          ...config,
        });

        if (!parsed.ok) {
          return { ok: false, integration, errors: parsed.errors };
        }

        await this.#copyInto({ profileId: target.id, profileDir: target.dir, integration });

        try {
          await writeProfileConfigFile(target.dir, {
            integrations: enabled
              ? profileConfig.integrations
              : [...profileConfig.integrations, integration.id],
            integrationConfig:
              integration.configFields.length > 0
                ? { ...profileConfig.integrationConfig, [integration.id]: parsed.values }
                : profileConfig.integrationConfig,
          });
        } catch (error) {
          await rm(destination, { recursive: true, force: true });
          throw error;
        }

        return { ok: true, integration };
      }),
    );
  }

  async updatesFor(profile: LoadedProfile): Promise<string[]> {
    const updates: string[] = [];

    for (const copy of this.#copies.listForProfile(profile.id)) {
      const source = this.#registry.get(copy.sourceProfileId);

      if (source === undefined) {
        continue;
      }

      const path = integrationPath({ id: copy.name, kind: copy.kind });
      const copyHash = await hashDirIfPresent(join(profile.dir, path));
      const sourceHash = await hashDirIfPresent(join(source.dir, path));

      if (
        copyHash === copy.sourceHash &&
        sourceHash !== undefined &&
        sourceHash !== copy.sourceHash
      ) {
        updates.push(agentCatalogId(profile.id, copy.name));
      }
    }

    return updates;
  }

  async updateProfileCopy({
    profile,
    integrationId,
  }: {
    profile: LoadedProfile;
    integrationId: string;
  }): Promise<void> {
    const notACopy = new RpcError(400, `"${integrationId}" is not a copy from another profile`);
    const owned = this.ownedBy(profile).find(
      (integration) => integration.catalogId === integrationId,
    );

    if (owned === undefined) {
      throw notACopy;
    }

    const copy = this.#copies
      .listForProfile(profile.id)
      .find((row) => isSameIntegration({ id: row.name, kind: row.kind }, owned));

    if (copy === undefined) {
      throw notACopy;
    }

    const source = this.all().find(
      (integration) =>
        integration.source.kind === "agent" &&
        integration.source.profileId === copy.sourceProfileId &&
        isSameIntegration(integration, { id: copy.name, kind: copy.kind }),
    );

    if (source === undefined) {
      throw notACopy;
    }

    await this.copyInto({ profileId: profile.id, profileDir: profile.dir, integration: source });
  }

  async remove({
    profile,
    integration,
  }: {
    profile: LoadedProfile;
    integration: CatalogIntegration;
  }): Promise<void> {
    await this.#serialize(async () => {
      await rm(await profileDestination(profile.dir, integration), {
        recursive: true,
        force: true,
      });

      if (integration.mcpServer !== undefined) {
        await rm(await mcpServerFile(profile.dir, integration.id), { force: true });
      }

      this.#copies.delete({ profileId: profile.id, kind: integration.kind, name: integration.id });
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

  profileName(id: ProfileId): string {
    return this.#records.get(id).name;
  }
}
