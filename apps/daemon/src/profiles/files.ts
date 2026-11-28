import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  modelSelectionSchema,
  profileConfigSchema,
  profileLayout,
  RpcError,
  type CreateProfileInput,
  type ProfileConfig,
  type ProfileId,
  integrationPath,
  type UpdateProfileInput,
} from "@tetherbox/core";
import { z } from "zod";
import { isMissing, pathExists, readJson, replaceFile } from "../file-store.ts";
import { commitAll, commitFile, initRepo } from "./git-repo.ts";
import type { CatalogIntegration, IntegrationCatalog } from "./integration-catalog.ts";
import { loadProfile } from "./registry.ts";

function isAlreadyExists(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

async function writeProfileConfigFile(
  profileDir: string,
  profileConfig: ProfileConfig,
): Promise<void> {
  await replaceFile(
    join(profileDir, profileLayout.config),
    `${JSON.stringify(profileConfig, null, 2)}\n`,
  );
}

export async function readProfileMemoryFile(profileDir: string): Promise<string> {
  try {
    return await readFile(join(profileDir, profileLayout.memory), "utf8");
  } catch (error) {
    if (isMissing(error)) {
      return "";
    }

    throw error;
  }
}

export async function writeProfileMemoryFile(profileDir: string, content: string): Promise<void> {
  await replaceFile(join(profileDir, profileLayout.memory), content);
}

export async function addBuiltinToProfileConfig(
  profileDir: string,
  integrationId: string,
): Promise<void> {
  const config = profileConfigSchema.safeParse(
    await readJson(join(profileDir, profileLayout.config)),
  );

  if (!config.success) {
    throw new RpcError(400, z.prettifyError(config.error));
  }

  await writeProfileConfigFile(profileDir, {
    ...config.data,
    integrations: [...new Set([...config.data.integrations, integrationId])],
  });
}

function builtinIds(integrations: readonly CatalogIntegration[]): string[] {
  return integrations
    .filter((integration) => integration.source.kind === "builtin")
    .map((integration) => integration.id);
}

export async function createProfileOnDisk({
  profilesDir,
  catalog,
  input,
}: {
  profilesDir: string;
  catalog: IntegrationCatalog;
  input: CreateProfileInput;
}): Promise<ProfileConfig> {
  const selected = catalog.resolve(input.integrations);
  const paths = new Set(selected.map((integration) => integrationPath(integration)));

  if (paths.size < selected.length) {
    throw new RpcError(400, "pick at most one integration with each name");
  }

  const profileConfig = profileConfigSchema.parse({
    integrations: builtinIds(selected),
    integrationConfig: input.integrationConfig,
  });
  const profileDir = join(profilesDir, input.id);

  await mkdir(profilesDir, { recursive: true });

  try {
    await mkdir(profileDir);
  } catch (error) {
    if (isAlreadyExists(error)) {
      throw new RpcError(409, `profile "${input.id}" already exists at ${profileDir}`);
    }

    throw error;
  }

  try {
    await writeProfileConfigFile(profileDir, profileConfig);
    await writeFile(join(profileDir, profileLayout.memory), `# ${input.name}\n`);

    for (const integration of selected) {
      await catalog.copyInto({ profileId: input.id, profileDir, integration });
    }

    await initRepo(profileDir);
    await commitAll(profileDir, "Initialize profile");
  } catch (error) {
    await rm(profileDir, { recursive: true, force: true });
    throw error;
  }

  return profileConfig;
}

export async function updateProfileOnDisk({
  profilesDir,
  catalog,
  id,
  input,
}: {
  profilesDir: string;
  catalog: IntegrationCatalog;
  id: ProfileId;
  input: Pick<UpdateProfileInput, "integrations" | "integrationConfig">;
}): Promise<ProfileConfig> {
  const profileDir = join(profilesDir, id);

  if (!(await pathExists(profileDir))) {
    throw new RpcError(404, `profile "${id}" does not exist`);
  }

  const load = await loadProfile(id, profileDir);

  if (load.kind === "invalid") {
    throw new RpcError(400, load.issues.map((issue) => issue.message).join("; "));
  }

  const profile = load.profile;
  let integrationIds = profile.config.integrations;

  if (input.integrations !== undefined) {
    const requested = catalog.resolve(input.integrations);

    for (const integration of requested) {
      if (integration.source.kind === "agent" && integration.source.profileId !== id) {
        throw new RpcError(400, `"${integration.id}" is in another profile; add it to copy it`);
      }

      if (integration.source.kind !== "builtin") {
        continue;
      }

      const exists = await pathExists(join(profileDir, integrationPath(integration)));

      if (exists && profile.config.integrations.includes(integration.id)) {
        continue;
      }

      if (exists) {
        throw new RpcError(
          409,
          `"${integration.id}" already exists in this profile; remove it first`,
        );
      }

      await catalog.copyInto({ profileId: id, profileDir, integration });
    }

    const requestedIds = new Set(requested.map((integration) => integration.catalogId));

    for (const integration of catalog.ownedBy(profile)) {
      if (!requestedIds.has(integration.catalogId)) {
        await catalog.remove({ profile, integration });
      }
    }

    integrationIds = builtinIds(requested);
  }

  const updated = profileConfigSchema.parse({
    integrations: integrationIds,
    integrationConfig: input.integrationConfig ?? profile.config.integrationConfig,
  });

  await writeProfileConfigFile(profileDir, updated);

  return updated;
}

const legacyProfileFieldsSchema = z.object({
  name: z.string().trim().min(1).optional().catch(undefined),
  model: modelSelectionSchema.optional().catch(undefined),
});

export async function takeLegacyProfileFields(
  profileDir: string,
): Promise<z.infer<typeof legacyProfileFieldsSchema>> {
  const path = join(profileDir, profileLayout.config);
  let raw: unknown;

  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch {
    return {};
  }

  if (typeof raw !== "object" || raw === null || !("name" in raw || "model" in raw)) {
    return {};
  }

  const legacy = legacyProfileFieldsSchema.parse(raw);
  const config = profileConfigSchema.safeParse(raw);

  if (config.success) {
    await writeProfileConfigFile(profileDir, config.data);
    await commitFile({
      dir: profileDir,
      file: profileLayout.config,
      message: "Move profile name and model to Tetherbox settings",
    });
  }

  return legacy;
}

export async function deleteProfileOnDisk(profilesDir: string, id: ProfileId): Promise<void> {
  const profileDir = join(profilesDir, id);

  if (!(await pathExists(profileDir))) {
    throw new RpcError(404, `profile "${id}" does not exist`);
  }

  await rm(profileDir, { recursive: true, force: true });
}
