import { constants } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  cronJobSchema,
  entryNameSchema,
  profileConfigSchema,
  profileIdSchema,
  profileLayout,
  integrationFromManifestSchema,
  integrationKindDirs,
  integrationKindSchema,
  integrationPath,
  mcpServerSchema,
  webhookSchema,
  type CronJob,
  type McpServer,
  type EntryName,
  type ProfileConfig,
  type ProfileId,
  type ProfileIssue,
  type Integration,
  type IntegrationKind,
  type Webhook,
} from "@tetherbox/core";
import { getBuiltinIntegration } from "@tetherbox/starters";
import { z } from "zod";
import { isMissing, pathExists, readJson } from "../file-store.ts";

export interface LoadedProfile {
  id: ProfileId;
  dir: string;
  config: ProfileConfig;
  cron: ReadonlyMap<EntryName, CronJob>;
  webhooks: ReadonlyMap<EntryName, Webhook>;
  mcpServers: ReadonlyMap<EntryName, McpServer>;
  authoredIntegrations: readonly Integration[];
}

export type ProfileLoad =
  | { kind: "loaded"; profile: LoadedProfile; issues: ProfileIssue[] }
  | { kind: "invalid"; issues: [ProfileIssue, ...ProfileIssue[]] };

export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function readProfileConfigFile(dir: string): Promise<ProfileConfig> {
  const content = await readFile(join(dir, profileLayout.config), {
    encoding: "utf8",
    flag: constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  });
  let raw: unknown;

  try {
    raw = JSON.parse(content);
  } catch {
    throw new Error(`${profileLayout.config} must contain valid JSON`);
  }

  const parsed = profileConfigSchema.safeParse(raw);

  if (!parsed.success) {
    throw new Error(z.prettifyError(parsed.error));
  }

  return parsed.data;
}

async function loadEntries<T>(
  dir: string,
  schema: z.ZodType<T>,
  issues: ProfileIssue[],
): Promise<Map<EntryName, T>> {
  const entries = new Map<EntryName, T>();
  let files: string[];

  try {
    files = await readdir(dir);
  } catch (error) {
    if (isMissing(error)) {
      return entries;
    }

    throw error;
  }

  for (const file of files.filter((name) => name.endsWith(".json"))) {
    const path = join(dir, file);
    const name = entryNameSchema.safeParse(file.slice(0, -".json".length));

    if (!name.success) {
      issues.push({ file: path, message: "file name must be a lowercase slug" });
      continue;
    }

    try {
      const parsed = schema.safeParse(await readJson(path));

      if (parsed.success) {
        entries.set(name.data, parsed.data);
      } else {
        issues.push({ file: path, message: z.prettifyError(parsed.error) });
      }
    } catch (error) {
      issues.push({ file: path, message: describe(error) });
    }
  }

  return entries;
}

export async function loadIntegrationDirs({
  root,
  issues,
  skip,
}: {
  root: string;
  issues: ProfileIssue[];
  skip: (id: string, kind: IntegrationKind) => boolean;
}): Promise<Integration[]> {
  const loaded: Integration[] = [];

  for (const kind of integrationKindSchema.options) {
    let entries;

    try {
      entries = await readdir(join(root, integrationKindDirs[kind]), { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) {
        continue;
      }

      throw error;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || skip(entry.name, kind)) {
        continue;
      }

      const manifestPath = join(
        root,
        integrationPath({ id: entry.name, kind }),
        profileLayout.integrationManifest,
      );
      const missingMessage = `missing ${profileLayout.integrationManifest}; describe this ${kind} so other profiles can add it`;

      try {
        const parsed = integrationFromManifestSchema(entry.name, kind).safeParse(
          await readJson(manifestPath),
        );

        if (parsed.success) {
          loaded.push(parsed.data);
        } else {
          issues.push({ file: manifestPath, message: z.prettifyError(parsed.error) });
        }
      } catch (error) {
        issues.push({
          file: manifestPath,
          message: isMissing(error) ? missingMessage : describe(error),
        });
      }
    }
  }

  return loaded;
}

export async function loadProfile(id: ProfileId, dir: string): Promise<ProfileLoad> {
  const configPath = join(dir, profileLayout.config);
  let config: ProfileConfig;

  try {
    config = await readProfileConfigFile(dir);
  } catch (error) {
    return { kind: "invalid", issues: [{ file: configPath, message: describe(error) }] };
  }

  const issues: ProfileIssue[] = [];
  const cronDir = join(dir, profileLayout.cronDir);
  const webhooksDir = join(dir, profileLayout.webhooksDir);
  const cron = await loadEntries(cronDir, cronJobSchema, issues);
  const webhooks = await loadEntries(webhooksDir, webhookSchema, issues);
  const mcpServers = await loadEntries(join(dir, profileLayout.mcpDir), mcpServerSchema, issues);
  const authoredIntegrations = await loadIntegrationDirs({
    root: dir,
    issues,
    skip: (integrationId, kind) =>
      config.integrations.includes(integrationId) &&
      getBuiltinIntegration(integrationId)?.kind === kind,
  });

  for (const integrationId of config.integrations) {
    const builtin = getBuiltinIntegration(integrationId);

    if (builtin !== undefined && !(await pathExists(join(dir, integrationPath(builtin))))) {
      issues.push({
        file: configPath,
        message: `"${integrationId}" is enabled but ${integrationPath(builtin)} is missing; enable it again`,
      });
    }
  }

  const profile: LoadedProfile = {
    id,
    dir,
    config,
    cron,
    webhooks,
    mcpServers,
    authoredIntegrations,
  };

  return { kind: "loaded", profile, issues };
}

/**
 * Profiles live on disk as `<profilesDir>/<id>/`. The registry is a cache of the last valid load
 * of each one; the files stay the source of truth.
 */
export class ProfileRegistry {
  readonly #profilesDir: string;
  #profiles = new Map<ProfileId, LoadedProfile>();
  #queue: Promise<void> = Promise.resolve();

  constructor(profilesDir: string) {
    this.#profilesDir = profilesDir;
  }

  #serialize<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(task, task);

    this.#queue = next.then(
      () => undefined,
      () => undefined,
    );

    return next;
  }

  loadAll(): Promise<ProfileIssue[]> {
    return this.#serialize(() => this.#loadAll());
  }

  reload(id: ProfileId): Promise<ProfileLoad> {
    return this.#serialize(() => this.#reload(id));
  }

  async #loadAll(): Promise<ProfileIssue[]> {
    const issues: ProfileIssue[] = [];
    let dirs;

    try {
      dirs = await readdir(this.#profilesDir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) {
        this.#profiles = new Map();

        return issues;
      }

      throw error;
    }

    const next = new Map<ProfileId, LoadedProfile>();

    for (const entry of dirs
      .filter((dirent) => dirent.isDirectory())
      .toSorted((a, b) => a.name.localeCompare(b.name))) {
      const id = profileIdSchema.safeParse(entry.name);

      if (!id.success) {
        issues.push({ file: join(this.#profilesDir, entry.name), message: "invalid profile id" });
        continue;
      }

      const load = await loadProfile(id.data, join(this.#profilesDir, id.data));

      if (load.kind === "invalid") {
        issues.push(...load.issues);

        const previous = this.#profiles.get(id.data);

        if (previous !== undefined) {
          next.set(id.data, previous);
        }

        continue;
      }

      issues.push(...load.issues);
      next.set(id.data, load.profile);
    }

    this.#profiles = next;

    return issues;
  }

  async #reload(id: ProfileId): Promise<ProfileLoad> {
    const load = await loadProfile(id, join(this.#profilesDir, id));

    if (load.kind === "invalid") {
      return load;
    }

    this.#profiles.set(id, load.profile);

    return load;
  }

  get(id: ProfileId): LoadedProfile | undefined {
    return this.#profiles.get(id);
  }

  remove(id: ProfileId): Promise<boolean> {
    return this.#serialize(async () => this.#profiles.delete(id));
  }

  all(): LoadedProfile[] {
    return [...this.#profiles.values()];
  }
}
