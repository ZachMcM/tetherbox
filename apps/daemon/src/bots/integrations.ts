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
  type ModuleIssue,
  type BotId,
  type BotIssue,
  type IntegrationKey,
  type RunId,
} from "@tetherbox/core";
import type { AgentProcessRunner } from "../clis/agent-process.ts";
import type { BotIntegrationTable } from "../db/bot-integrations.ts";
import { createKeyedLock, pathExists } from "../file-store.ts";
import { initRepo, commitAll } from "./git-repo.ts";
import { describe, loadEntries, loadIntegrationDirs } from "./registry.ts";
import { readIntegrationConfig, readIntegrationJson } from "./integration-files.ts";
import { installStarter, requireStarter } from "./starters.ts";

export interface LoadedIntegrations {
  integrations: Integration[];
  mcpServers: Map<EntryName, McpServer>;
  config: IntegrationConfig;
  issues: BotIssue[];
}

export type IntegrationSetupPreparation =
  | { kind: "ready"; loaded: LoadedIntegrations }
  | { kind: "disabled" }
  | { kind: "pending-elsewhere" }
  | { kind: "missing"; issues: BotIssue[] };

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
  table: BotIntegrationTable;
}

export class IntegrationRegistry {
  readonly dir: string;
  readonly #runner: AgentProcessRunner;
  readonly #table: BotIntegrationTable;
  readonly #lock = createKeyedLock<string>();
  readonly #activeTurns = new Map<RunId, BotId>();
  readonly #pending = new Map<IntegrationKey, BotId | undefined>();
  readonly #moduleIssues = new Map<string, ModuleIssue[]>();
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

  recordModuleIssues(checkedModuleIds: readonly string[], issues: readonly ModuleIssue[]): void {
    for (const id of checkedModuleIds) {
      this.#moduleIssues.delete(id);
    }

    for (const issue of issues) {
      const existing = this.#moduleIssues.get(issue.moduleId);

      if (existing === undefined) {
        this.#moduleIssues.set(issue.moduleId, [issue]);
      } else {
        existing.push(issue);
      }
    }
  }

  moduleIssues(): ModuleIssue[] {
    const installedModules = new Set(
      this.#loaded.integrations.flatMap((entry) => (entry.kind === "module" ? [entry.id] : [])),
    );
    const result: ModuleIssue[] = [];

    for (const [moduleId, issues] of this.#moduleIssues) {
      if (installedModules.has(moduleId)) {
        result.push(...issues);
      }
    }

    return result;
  }

  async #requireDirectory(): Promise<void> {
    if (!(await lstat(this.dir)).isDirectory()) {
      throw new RpcError(409, `${this.dir} must be a directory`);
    }
  }

  async read(): Promise<LoadedIntegrations> {
    await this.#requireDirectory();
    const issues: BotIssue[] = [];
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
      collect(
        mcpDir,
        () => loadEntries(this.dir, mcpDir, mcpServerSchema, issues, read),
        new Map(),
      ),
      collect(join(this.dir, integrationsLayout.config), () => readIntegrationConfig(this.dir), {}),
    ]);

    return { integrations, mcpServers, config, issues };
  }

  async #reload(finishing?: BotId): Promise<LoadedIntegrations> {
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

    for (const key of this.#pending.keys()) {
      if (!installedKeys.has(key)) {
        this.#pending.delete(key);
      }
    }

    const activeBots = new Set(this.#activeTurns.values());
    const onlyActive = activeBots.size === 1 ? activeBots.values().next().value : undefined;
    const pending = new Set<IntegrationKey>();

    for (const key of installed) {
      const origin = this.#pending.get(key) ?? onlyActive;

      if (
        !known.has(key) &&
        activeBots.size > 0 &&
        (finishing === undefined || (origin !== undefined && origin !== finishing))
      ) {
        this.#pending.set(key, origin);
        pending.add(key);
        continue;
      }

      this.#table.reconcile(key, finishing);
      this.#pending.delete(key);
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

  beginTurn(run: RunId, bot: BotId): Promise<IntegrationRef[]> {
    return this.#lock.withLock(this.dir, async () => {
      await this.#reload();
      this.#activeTurns.set(run, bot);

      return this.enabledRefs(bot);
    });
  }

  finishTurn(run: RunId, bot: BotId): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, async () => {
      try {
        const loaded = await this.#reload(bot);

        await commitAll(this.dir, `Turn in bot ${bot}`, this.#runner);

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

  enabledRefs(bot: BotId): IntegrationRef[] {
    const enabled = this.#table.enabledKeys(bot);

    return integrationRefs(this.#loaded).filter((ref) => enabled.has(integrationKey(ref)));
  }

  async installStarter(
    starterId: string,
    config: Readonly<Record<string, string>>,
    onlyBot?: BotId,
  ): Promise<{ loaded: LoadedIntegrations; ref: IntegrationRef }> {
    const starter = requireStarter(starterId);
    const ref = starterRef(starter);
    const loaded = await this.change(`Install ${starterId}`, async () => {
      await installStarter({ dir: this.dir, starter, config });
      this.#table.setInitialEnablement(integrationKey(ref), onlyBot);
    });

    return { loaded, ref };
  }

  #claimPending(key: IntegrationKey, bot: BotId): boolean {
    const origin = this.#pending.get(key);

    if (origin !== undefined && origin !== bot) {
      return false;
    }

    this.#table.reconcile(key, bot);
    this.#pending.delete(key);

    return true;
  }

  setEnabled(
    ref: IntegrationRef,
    bot: BotId,
    enabled: boolean,
    requester?: BotId,
  ): Promise<LoadedIntegrations> {
    const key = integrationKey(ref);

    return this.change(
      `${enabled ? "Enable" : "Disable"} ${key} in ${bot}`,
      async (loaded) => {
        if (this.#pending.has(key)) {
          if (requester === undefined || !this.#claimPending(key, requester)) {
            throw new RpcError(
              409,
              `${key} is pending in another bot's active turn. Try again after that turn finishes.`,
            );
          }
        } else if (!integrationRefs(loaded).some((entry) => integrationKey(entry) === key)) {
          throw new RpcError(404, `No integration ${key}`);
        }

        this.#table.set(bot, key, enabled);
      },
      { allowEmpty: true },
    );
  }

  prepareSetup(ref: IntegrationRef, bot: BotId): Promise<IntegrationSetupPreparation> {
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

      if (!this.#claimPending(key, bot)) {
        return { kind: "pending-elsewhere" };
      }

      const updated = await this.#reload();

      if (!this.#table.enabledKeys(bot).has(key)) {
        return { kind: "disabled" };
      }

      return { kind: "ready", loaded: updated };
    });
  }
}
