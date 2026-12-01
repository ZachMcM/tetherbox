import { lstat, mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationKey,
  integrationsLayout,
  mcpServerSchema,
  RpcError,
  type EntryName,
  type Integration,
  type IntegrationConfig,
  type IntegrationRef,
  type McpServer,
  type ProfileId,
  type ProfileIssue,
} from "@tetherbox/core";
import type { AgentProcessRunner } from "../clis/agent-process.ts";
import type { ProfileIntegrationTable } from "../db/profile-integrations.ts";
import { createKeyedLock } from "../file-store.ts";
import { initRepo, commitAll } from "./git-repo.ts";
import { describe, loadEntries, loadIntegrationDirs } from "./registry.ts";
import { readIntegrationConfig, readIntegrationJson } from "./integration-files.ts";

export interface LoadedIntegrations {
  integrations: Integration[];
  mcpServers: Map<EntryName, McpServer>;
  config: IntegrationConfig;
  issues: ProfileIssue[];
}

function refs({ integrations, mcpServers }: LoadedIntegrations): IntegrationRef[] {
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

  async #reload(origin?: ProfileId): Promise<LoadedIntegrations> {
    const loaded = await this.read();

    for (const ref of refs(loaded)) {
      this.#table.reconcile(integrationKey(ref), origin);
    }

    this.#loaded = loaded;

    return loaded;
  }

  reload(): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, () => this.#reload());
  }

  finishTurn(profile: ProfileId): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, async () => {
      const loaded = await this.#reload(profile);

      await commitAll(this.dir, `Turn in profile ${profile}`, this.#runner);

      return loaded;
    });
  }

  change(
    message: string,
    write: (loaded: LoadedIntegrations) => Promise<void>,
  ): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, async () => {
      const loaded = await this.#reload();

      await write(loaded);
      const updated = await this.#reload();

      await commitAll(this.dir, message, this.#runner);

      return updated;
    });
  }

  enabledRefs(profile: ProfileId): IntegrationRef[] {
    const enabled = this.#table.enabledKeys(profile);

    return refs(this.#loaded).filter((ref) => enabled.has(integrationKey(ref)));
  }

  setEnabled(
    ref: IntegrationRef,
    profile: ProfileId,
    enabled: boolean,
  ): Promise<LoadedIntegrations> {
    return this.#lock.withLock(this.dir, async () => {
      const loaded = await this.#reload();
      const key = integrationKey(ref);

      if (!refs(loaded).some((entry) => integrationKey(entry) === key)) {
        throw new RpcError(404, `No integration ${key}`);
      }

      this.#table.set(profile, key, enabled);

      return loaded;
    });
  }
}
