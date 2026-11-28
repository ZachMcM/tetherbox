import { existsSync } from "node:fs";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  integrationConfigSchema,
  integrationKindDirs,
  profileLayout,
  type ProfileIssue,
} from "@tetherbox/core";
import { z } from "zod";
import { isMissing } from "../file-store.ts";
import { commitAll } from "./git-repo.ts";
import {
  hashDir,
  LIBRARY_DIR_NAME,
  SYNC_STATE_FILE_NAME,
  syncStateSchema,
} from "./integration-catalog.ts";
import { describe } from "./registry.ts";

const LEGACY_MANIFEST = "starter.json";
const LEGACY_SYNC_STATE_FILE_NAME = "library-sync.json";
const COMMIT_MESSAGE = "Rename starters to integrations";

const legacyProfileConfigSchema = z.looseObject({
  starters: z.array(z.string()).optional(),
  starterConfig: integrationConfigSchema.optional(),
  integrations: z.array(z.string()).optional(),
  integrationConfig: integrationConfigSchema.optional(),
});

const legacyManifestSchema = z.looseObject({
  secrets: z
    .array(
      z.looseObject({
        fromConfigUrl: z.looseObject({ starterId: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function subdirs(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });

    return entries.filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name));
  } catch (error) {
    if (isMissing(error)) {
      return [];
    }

    throw error;
  }
}

async function renameConfigUrlRefs(manifestPath: string): Promise<void> {
  const manifest = legacyManifestSchema.safeParse(await readJson(manifestPath).catch(() => null));

  if (!manifest.success || manifest.data.secrets === undefined) {
    return;
  }

  let changed = false;
  const secrets = manifest.data.secrets.map((secret) => {
    if (secret.fromConfigUrl?.starterId === undefined) {
      return secret;
    }

    const { starterId, ...fromConfigUrl } = secret.fromConfigUrl;

    changed = true;

    return { ...secret, fromConfigUrl: { ...fromConfigUrl, integrationId: starterId } };
  });

  if (changed) {
    await writeJson(manifestPath, { ...manifest.data, secrets });
  }
}

/** Maps each migrated folder's hash before the rename to its hash after. */
async function migrateManifests(root: string): Promise<Map<string, string>> {
  const rehashed = new Map<string, string>();

  for (const kindDir of Object.values(integrationKindDirs)) {
    for (const dir of await subdirs(join(root, kindDir))) {
      const legacyPath = join(dir, LEGACY_MANIFEST);
      const manifestPath = join(dir, profileLayout.integrationManifest);

      if (!existsSync(legacyPath) || existsSync(manifestPath)) {
        continue;
      }

      const before = await hashDir(dir);

      await rename(legacyPath, manifestPath);
      await renameConfigUrlRefs(manifestPath);
      rehashed.set(before, await hashDir(dir));
    }
  }

  return rehashed;
}

async function migrateProfileConfig(profileDir: string): Promise<boolean> {
  const path = join(profileDir, profileLayout.config);
  let raw: unknown;

  try {
    raw = await readJson(path);
  } catch {
    return false;
  }

  const parsed = legacyProfileConfigSchema.safeParse(raw);

  if (!parsed.success) {
    throw new Error(`${path}: ${z.prettifyError(parsed.error)}`);
  }

  const { starters, starterConfig, integrations, integrationConfig, ...rest } = parsed.data;

  if (starters === undefined && starterConfig === undefined) {
    return false;
  }

  await writeJson(path, {
    ...rest,
    integrations: [...new Set([...(starters ?? []), ...(integrations ?? [])])],
    integrationConfig: { ...starterConfig, ...integrationConfig },
  });

  return true;
}

async function commitIfRepo(dir: string): Promise<void> {
  if (existsSync(join(dir, ".git"))) {
    await commitAll(dir, COMMIT_MESSAGE);
  }
}

async function migrateSyncState(
  dataDir: string,
  rehashedByProfile: ReadonlyMap<string, ReadonlyMap<string, string>>,
): Promise<void> {
  const legacyPath = join(dataDir, LEGACY_SYNC_STATE_FILE_NAME);
  const path = join(dataDir, SYNC_STATE_FILE_NAME);

  if (!existsSync(legacyPath)) {
    return;
  }

  if (existsSync(path)) {
    await rm(legacyPath);

    return;
  }

  const state = syncStateSchema.safeParse(await readJson(legacyPath).catch(() => null));

  if (state.success) {
    const seen = Object.fromEntries(
      Object.entries(state.data.seen).map(([profileId, hashes]) => {
        const rehashed = rehashedByProfile.get(profileId);

        return [
          profileId,
          Object.fromEntries(
            Object.entries(hashes).map(([id, hash]) => [id, rehashed?.get(hash) ?? hash]),
          ),
        ];
      }),
    );

    await writeJson(legacyPath, { ...state.data, seen });
  }

  await rename(legacyPath, path);
}

/** Renames starter files and keys from before integrations to their integration names. */
export async function migrateToIntegrations({
  dataDir,
  profilesDir,
}: {
  dataDir: string;
  profilesDir: string;
}): Promise<ProfileIssue[]> {
  const issues: ProfileIssue[] = [];
  const rehashedByProfile = new Map<string, Map<string, string>>();

  for (const profileDir of await subdirs(profilesDir)) {
    try {
      const rehashed = await migrateManifests(profileDir);
      const configChanged = await migrateProfileConfig(profileDir);

      if (rehashed.size > 0 || configChanged) {
        await commitIfRepo(profileDir);
      }

      rehashedByProfile.set(basename(profileDir), rehashed);
    } catch (error) {
      issues.push({
        file: profileDir,
        message: `could not rename starters to integrations: ${describe(error)}`,
      });
    }
  }

  try {
    const libraryDir = join(dataDir, LIBRARY_DIR_NAME);

    if ((await migrateManifests(libraryDir)).size > 0) {
      await commitIfRepo(libraryDir);
    }

    await migrateSyncState(dataDir, rehashedByProfile);
  } catch (error) {
    issues.push({
      file: dataDir,
      message: `could not rename the starter library: ${describe(error)}`,
    });
  }

  return issues;
}
