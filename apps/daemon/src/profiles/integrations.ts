import { lstat, mkdir } from "node:fs/promises";
import { join, sep } from "node:path";
import {
  integrationEntryPath,
  integrationKey,
  integrationsLayout,
  mcpServerSchema,
  RpcError,
  starterRef,
  type EntryName,
  type Integration,
  type IntegrationConfig,
  type IntegrationRef,
  type McpServer,
  type ProfileId,
  type ProfileIssue,
  type IntegrationKey,
  type RunId,
} from "@tetherbox/core";
import type { AgentProcessRunner } from "../clis/agent-process.ts";
import type { ProfileIntegrationTable } from "../db/profile-integrations.ts";
import { createKeyedLock, pathExists } from "../file-store.ts";
import { initRepo, commitAll } from "./git-repo.ts";
import { describe, loadEntries, loadIntegrationDirs } from "./registry.ts";
import { readIntegrationConfig, readIntegrationJson } from "./integration-files.ts";
import { installStarter, requireStarter } from "./starters.ts";

export interface LoadedIntegrations {
  integrations: Integration[];
  mcpServers: Map<EntryName, McpServer>;
  config: IntegrationConfig;
  issues: ProfileIssue[];
}

export type IntegrationSetupPreparation =
  | { kind: "ready"; loaded: LoadedIntegrations }
  | { kind: "disabled" }
  | { kind: "pending-elsewhere" }
  | { kind: "missing"; issues: ProfileIssue[] };

export function integrationRefs({
  integrations,
  mcpServers,
}: LoadedIntegrations): IntegrationRef[] {
  return [
    ...integrations.map(({ kind, id }) => ({ kind, id })),
    ...Array.from(mcpServers.keys(), (name) => ({ kind: "mcp" as const, name })),
  ];
}

interface IntegrationRegistryOptions {
  dir: string;
  runner: AgentProcessRunner;
  table: ProfileIntegrationTable;
}

export class IntegrationRegistry {
  readonly dir: string;
  readonly #runner: AgentProcessRunner;
  readonly #table: ProfileIntegrationTable;
  readonly #lock = createKeyedLock<string>();
  readonly #activeTurns = new Map<RunId, ProfileId>();
  readonly #pendingOrigins = new Map<IntegrationKey, ProfileId>();
  #loaded: LoadedIntegrations = { integrations: [], mcpServers: new Map(), config: {}, issues: [] };

  private constructor({ dir, runner, table }: IntegrationRegistryOptions) {
    this.dir = dir;
    this.#runner = runner;
    this.#table = table;
  }

  static async open(options: IntegrationRegistryOptions): Promise<IntegrationRegistry> {
    const registry = new IntegrationRegistry(options);

    await mkdir(registry.dir, { recursive: true });
    await registry.#requireDirectory();
    await initRepo(registry.dir, registry.#runner);

    return registry;
  }

  current(): LoadedIntegrations {
    return this.#loaded;
  }

  async #requireDirectory(): Promise<void> {
    if (!(await lstat(this.dir)).isDirectory()) {
      throw new RpcError(409, `${this.dir} must be a directory`);
    }
  }

  async read(): Promise<LoadedIntegrations> {
    await this.#requireDirectory();
    const issues: ProfileIssue[] = [];
    const read = (path: string) => readIntegrationJson(this.dir, path);
    const collect = async <T>(file: string, load: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await load();
      } catch (error) {
        issues.push({ file, message: describe(error) });

        return fallback;
      }
    };
    const mcpDir = join(this.dir, integrationsLayout.mcpDir);
    const [integrations, mcpServers, config] = await Promise.all([
      collect(this.dir, () => loadIntegrationDirs({ root: this.dir, issues, read }), []),
      collect(mcpDir, () => loadEntries(mcpDir, mcpServerSchema, issues, read), new Map()),
      collect(join(this.dir, integrationsLayout.config), () => readIntegrationConfig(this.dir), {}),
    ]);

    return { integrations, mcpServers, config, issues };
  }

  async #reload(finishing?: ProfileId): Promise<LoadedIntegrations> {
    const loaded = await this.read();
    const installed = integrationRefs(loaded).map(integrationKey);
    const installedKeys = new Set(installed);
    const known = new Set<IntegrationKey>();
    const canPrune = this.#activeTurns.size === (finishing === undefined ? 0 : 1);

    for (const ref of this.#table.refs()) {
      const key = integrationKey(ref);

      if (!canPrune || installedKeys.has(key) || (await this.#existsOnDisk(ref))) {
        known.add(key);
      } else {
        this.#table.remove(key);
      }
    }

    for (const key of this.#pendingOrigins.keys()) {
      if (!installedKeys.has(key)) {
        this.#pendingOrigins.delete(key);
      }
    }

    const activeProfiles = new Set(this.#activeTurns.values());
    const onlyActive = activeProfiles.size === 1 ? activeProfiles.values().next().value : undefined;
    const pending = new Set<IntegrationKey>();

    for (const key of installed) {
      const origin = this.#pendingOrigins.get(key) ?? onlyActive;

      if (
        !known.has(key) &&
        activeProfiles.size > 0 &&
        (finishing === undefined || (origin !== undefined && origin !== finishing))
      ) {
        if (origin !== undefined) {
          this.#pendingOrigins.set(key, origin);
        }

        pending.add(key);
        continue;
      }

      this.#table.reconcile(key, finishing);
      this.#pendingOrigins.delete(key);
    }

    loaded.integrations = loaded.integrations.filter(
      (entry) => !pending.has(integrationKey(entry)),
    );
    for (const name of loaded.mcpServers.keys()) {
      if (pending.has(integrationKey({ kind: "mcp", name }))) {
        loaded.mcpServers.delete(name);
      }
    }

    this.#loaded = loaded;

    return loaded;
  }

  #existsOnDisk(ref: IntegrationRef): Promise<boolean> {
    return pathExists(join(this.dir, integrationEntryPath(ref)));
  }

  reload(): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, () => this.#reload());
  }

  beginTurn(run: RunId, profile: ProfileId): Promise<IntegrationRef[]> {
    return this.#lock.withLock(this.dir, async () => {
      await this.#reload();
      this.#activeTurns.set(run, profile);

      return this.enabledRefs(profile);
    });
  }

  finishTurn(run: RunId, profile: ProfileId): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, async () => {
      try {
        const loaded = await this.#reload(profile);

        await commitAll(this.dir, `Turn in profile ${profile}`, this.#runner);

        return loaded;
      } finally {
        this.#activeTurns.delete(run);
      }
    });
  }

  change(
    message: string,
    write: (loaded: LoadedIntegrations) => Promise<void>,
    { allowEmpty = false } = {},
  ): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, async () => {
      const loaded = await this.#reload();

      await write(loaded);
      const updated = await this.#reload();

      await commitAll(this.dir, message, this.#runner, { allowEmpty });

      return updated;
    });
  }

  enabledRefs(profile: ProfileId): IntegrationRef[] {
    const enabled = this.#table.enabledKeys(profile);

    return integrationRefs(this.#loaded).filter((ref) => enabled.has(integrationKey(ref)));
  }

  async installStarter(
    starterId: string,
    config: Readonly<Record<string, string>>,
    onlyProfile?: ProfileId,
  ): Promise<{ loaded: LoadedIntegrations; ref: IntegrationRef }> {
    const starter = requireStarter(starterId);
    const ref = starterRef(starter);
    const loaded = await this.change(`Install ${starterId}`, async () => {
      await installStarter({ dir: this.dir, starter, config });
      this.#table.setInitialEnablement(integrationKey(ref), onlyProfile);
    });

    return { loaded, ref };
  }

  setEnabled(
    ref: IntegrationRef,
    profile: ProfileId,
    enabled: boolean,
  ): Promise<LoadedIntegrations> {
    const key = integrationKey(ref);

    return this.change(
      `${enabled ? "Enable" : "Disable"} ${key} in ${profile}`,
      async (loaded) => {
        if (!integrationRefs(loaded).some((entry) => integrationKey(entry) === key)) {
          throw new RpcError(404, `No integration ${key}`);
        }

        this.#table.set(profile, key, enabled);
      },
      { allowEmpty: true },
    );
  }

  prepareSetup(ref: IntegrationRef, profile: ProfileId): Promise<IntegrationSetupPreparation> {
    return this.#lock.withLock(this.dir, async () => {
      const loaded = await this.read();
      const key = integrationKey(ref);
      const exists = integrationRefs(loaded).some((entry) => integrationKey(entry) === key);

      if (!exists) {
        const target = join(this.dir, integrationEntryPath(ref));
        const issues = loaded.issues.filter(
          (issue) => issue.file === target || issue.file.startsWith(`${target}${sep}`),
        );

        return { kind: "missing", issues };
      }

      const pendingOrigin = this.#pendingOrigins.get(key);

      if (pendingOrigin !== undefined && pendingOrigin !== profile) {
        return { kind: "pending-elsewhere" };
      }

      this.#table.reconcile(key, profile);
      this.#pendingOrigins.delete(key);

      const updated = await this.#reload();

      if (!this.#table.enabledKeys(profile).has(key)) {
        return { kind: "disabled" };
      }

      return { kind: "ready", loaded: updated };
    });
  }
}
