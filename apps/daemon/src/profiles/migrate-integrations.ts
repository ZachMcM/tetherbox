import { existsSync } from "node:fs";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationConfigSchema,
  integrationKindDirs,
  profileLayout,
  type ProfileIssue,
} from "@tetherbox/core";
import { z } from "zod";
import { isMissing } from "../file-store.ts";
import { commitAll } from "./git-repo.ts";
import { describe } from "./registry.ts";

const LEGACY_MANIFEST = "starter.json";
const LEGACY_LIBRARY_PATHS = [
  "library",
  "library-staging",
  "library-sync.json",
  "integration-sync.json",
];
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

async function migrateManifests(profileDir: string): Promise<boolean> {
  let changed = false;

  for (const kindDir of Object.values(integrationKindDirs)) {
    for (const dir of await subdirs(join(profileDir, kindDir))) {
      const legacyPath = join(dir, LEGACY_MANIFEST);
      const manifestPath = join(dir, profileLayout.integrationManifest);

      if (!existsSync(legacyPath) || existsSync(manifestPath)) {
        continue;
      }

      await rename(legacyPath, manifestPath);
      await renameConfigUrlRefs(manifestPath);
      changed = true;
    }
  }

  return changed;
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

/**
 * Renames starter files and keys from before integrations, and deletes the starter library that
 * the cross-profile catalog replaced.
 */
export async function migrateToIntegrations({
  dataDir,
  profilesDir,
}: {
  dataDir: string;
  profilesDir: string;
}): Promise<ProfileIssue[]> {
  const issues: ProfileIssue[] = [];

  for (const profileDir of await subdirs(profilesDir)) {
    try {
      const manifestsChanged = await migrateManifests(profileDir);
      const configChanged = await migrateProfileConfig(profileDir);

      if (manifestsChanged || configChanged) {
        await commitIfRepo(profileDir);
      }
    } catch (error) {
      issues.push({
        file: profileDir,
        message: `could not rename starters to integrations: ${describe(error)}`,
      });
    }
  }

  for (const name of LEGACY_LIBRARY_PATHS) {
    await rm(join(dataDir, name), { recursive: true, force: true });
  }

  return issues;
}
