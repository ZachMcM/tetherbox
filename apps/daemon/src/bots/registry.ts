import { readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  cronJobSchema,
  entryNameSchema,
  botIdSchema,
  botLayout,
  integrationsLayout,
  integrationFromManifestSchema,
  integrationKindDirs,
  integrationKindSchema,
  integrationPath,
  webhookSchema,
  type CronJob,
  type EntryName,
  type BotId,
  type BotIssue,
  type Integration,
  type Webhook,
} from "@tetherbox/core";
import { z } from "zod";
import {
  assertContainedDirectory,
  assertContainedFile,
  ContainedFileError,
  isMissing,
  MAX_CONFIG_JSON_BYTES,
  readContainedDirectory,
  readContainedDirectoryEntries,
  readContainedJson,
} from "../file-store.ts";

export interface LoadedBot {
  id: BotId;
  dir: string;
  cron: ReadonlyMap<EntryName, CronJob>;
  webhooks: ReadonlyMap<EntryName, Webhook>;
}

export type BotLoad =
  | { kind: "loaded"; bot: LoadedBot; issues: BotIssue[] }
  | { kind: "invalid"; issues: [BotIssue, ...BotIssue[]] };

export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function loadEntries<T>(
  root: string,
  dir: string,
  schema: z.ZodType<T>,
  issues: BotIssue[],
  read: (path: string) => Promise<unknown> = (path) => readContainedJson(root, path),
): Promise<Map<EntryName, T>> {
  const entries = new Map<EntryName, T>();
  let files: string[];

  try {
    files = await readContainedDirectory(root, dir);
  } catch (error) {
    if (isMissing(error)) {
      return entries;
    }

    if (error instanceof ContainedFileError) {
      issues.push({ file: dir, message: describe(error) });

      return entries;
    }

    throw error;
  }

  for (const file of files.filter((name) => name.endsWith(".json"))) {
    const path = join(dir, file);
    const name = entryNameSchema.safeParse(file.slice(0, -".json".length));

    if (!name.success) {
      try {
        await assertContainedFile(root, path, { maxBytes: MAX_CONFIG_JSON_BYTES });
        issues.push({ file: path, message: "file name must be a lowercase slug" });
      } catch (error) {
        if (!isMissing(error) && !(error instanceof ContainedFileError)) {
          throw error;
        }
      }

      continue;
    }

    try {
      const parsed = schema.safeParse(await read(path));

      if (parsed.success) {
        entries.set(name.data, parsed.data);
      } else {
        issues.push({ file: path, message: z.prettifyError(parsed.error) });
      }
    } catch (error) {
      if (isMissing(error)) {
        continue;
      }

      if (error instanceof ContainedFileError) {
        try {
          await assertContainedDirectory(root, dir);
        } catch (dirError) {
          if (isMissing(dirError) || dirError instanceof ContainedFileError) {
            issues.push({ file: dir, message: describe(dirError) });

            return entries;
          }

          throw dirError;
        }
      }

      issues.push({ file: path, message: describe(error) });
    }
  }

  return entries;
}

export async function loadIntegrationDirs({
  root,
  issues,
  read,
}: {
  root: string;
  issues: BotIssue[];
  read: (path: string) => Promise<unknown>;
}): Promise<Integration[]> {
  const loaded: Integration[] = [];

  for (const kind of integrationKindSchema.options) {
    const kindDir = join(root, integrationKindDirs[kind]);
    let entries;

    try {
      entries = await readContainedDirectoryEntries(root, kindDir);
    } catch (error) {
      if (isMissing(error)) {
        continue;
      }

      if (error instanceof ContainedFileError) {
        issues.push({ file: kindDir, message: describe(error) });
        continue;
      }

      throw error;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const entryDir = join(root, integrationPath({ id: entry.name, kind }));
      const manifestPath = join(entryDir, integrationsLayout.integrationManifest);
      const missingMessage = `missing ${integrationsLayout.integrationManifest}; describe this ${kind}`;

      try {
        const parsed = integrationFromManifestSchema(entry.name, kind).safeParse(
          await read(manifestPath),
        );

        if (parsed.success) {
          loaded.push(parsed.data);
        } else {
          issues.push({ file: manifestPath, message: z.prettifyError(parsed.error) });
        }
      } catch (error) {
        if (isMissing(error)) {
          try {
            await assertContainedDirectory(root, entryDir);
          } catch (dirError) {
            if (isMissing(dirError) || dirError instanceof ContainedFileError) {
              continue;
            }

            throw dirError;
          }

          issues.push({ file: manifestPath, message: missingMessage });
          continue;
        }

        issues.push({ file: manifestPath, message: describe(error) });
      }
    }
  }

  return loaded;
}

export async function loadBot(id: BotId, dir: string): Promise<BotLoad> {
  const botsDir = dirname(resolve(dir));

  try {
    await assertContainedDirectory(botsDir, dir);
  } catch (error) {
    if (isMissing(error) || error instanceof ContainedFileError) {
      return { kind: "invalid", issues: [{ file: dir, message: "bot must be a directory" }] };
    }

    throw error;
  }

  const issues: BotIssue[] = [];
  const cronDir = join(dir, botLayout.cronDir);
  const webhooksDir = join(dir, botLayout.webhooksDir);
  const cron = await loadEntries(botsDir, cronDir, cronJobSchema, issues);
  const webhooks = await loadEntries(botsDir, webhooksDir, webhookSchema, issues);

  const bot: LoadedBot = {
    id,
    dir,
    cron,
    webhooks,
  };

  return { kind: "loaded", bot, issues };
}

/**
 * Bots live on disk as `<botsDir>/<id>/`. The registry is a cache of the last valid load
 * of each one; the files stay the source of truth.
 */
export class BotRegistry {
  readonly botsDir: string;
  #bots = new Map<BotId, LoadedBot>();
  #queue: Promise<void> = Promise.resolve();

  constructor(botsDir: string) {
    this.botsDir = botsDir;
  }

  #serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(task, task);

    this.#queue = next.then(
      () => undefined,
      () => undefined,
    );

    return next;
  }

  loadAll(): Promise<BotIssue[]> {
    return this.#serialize(() => this.#loadAll());
  }

  reload(id: BotId): Promise<BotLoad> {
    return this.#serialize(() => this.#reload(id));
  }

  async #loadAll(): Promise<BotIssue[]> {
    const issues: BotIssue[] = [];
    let dirs;

    try {
      dirs = await readdir(this.botsDir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) {
        this.#bots = new Map();

        return issues;
      }

      throw error;
    }

    const next = new Map<BotId, LoadedBot>();

    for (const entry of dirs
      .filter((dirent) => dirent.isDirectory())
      .toSorted((a, b) => a.name.localeCompare(b.name))) {
      const id = botIdSchema.safeParse(entry.name);

      if (!id.success) {
        issues.push({ file: join(this.botsDir, entry.name), message: "invalid bot id" });
        continue;
      }

      const load = await loadBot(id.data, join(this.botsDir, id.data));

      if (load.kind === "invalid") {
        issues.push(...load.issues);

        const previous = this.#bots.get(id.data);

        if (previous !== undefined) {
          next.set(id.data, previous);
        }

        continue;
      }

      issues.push(...load.issues);
      next.set(id.data, load.bot);
    }

    this.#bots = next;

    return issues;
  }

  async #reload(id: BotId): Promise<BotLoad> {
    const load = await loadBot(id, join(this.botsDir, id));

    if (load.kind === "invalid") {
      return load;
    }

    this.#bots.set(id, load.bot);

    return load;
  }

  get(id: BotId): LoadedBot | undefined {
    return this.#bots.get(id);
  }

  remove(id: BotId): Promise<boolean> {
    return this.#serialize(async () => this.#bots.delete(id));
  }

  all(): LoadedBot[] {
    return [...this.#bots.values()];
  }
}
