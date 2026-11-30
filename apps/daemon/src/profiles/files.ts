import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  profileConfigSchema,
  profileLayout,
  RpcError,
  integrationKindDirs,
  mcpServerPath,
  parseIntegrationConfig,
  resolveMcpStarterServer,
  type CreateProfileInput,
  type EntryName,
  type Integration,
  type IntegrationRef,
  type IntegrationConfig,
  type McpServer,
  type ProfileConfig,
  type ProfileId,
} from "@tetherbox/core";
import {
  createKeyedLock,
  isAlreadyExists,
  jsonFileContent,
  pathExists,
  writeFileAtomically,
} from "../file-store.ts";
import { commitAll, initRepo } from "./git-repo.ts";
import { readProfileConfigFile, type LoadedProfile } from "./registry.ts";
import type { Starters } from "./starters.ts";

export const profileConfigLock = createKeyedLock<string>();

export async function writeProfileConfigFile(
  profileDir: string,
  profileConfig: ProfileConfig,
): Promise<void> {
  await writeFileAtomically(
    join(profileDir, profileLayout.config),
    `${JSON.stringify(profileConfig, null, 2)}\n`,
  );
}

/**
 * Agent runs own profile directories, so a subdirectory such as `skills/` may be a symlink
 * planted to redirect the daemon's writes. Resolve it and refuse anything outside the profile.
 */
export async function profileSubdir(profileDir: string, name: string): Promise<string> {
  const dir = join(profileDir, name);

  await mkdir(dir, { recursive: true });

  if ((await realpath(dir)) !== join(await realpath(profileDir), name)) {
    throw new RpcError(409, `${dir} must be a directory inside the profile`);
  }

  return dir;
}

export async function writeMcpServerFile(
  profileDir: string,
  name: EntryName,
  server: McpServer,
): Promise<void> {
  await profileSubdir(profileDir, profileLayout.mcpDir);
  await writeFileAtomically(join(profileDir, mcpServerPath(name)), jsonFileContent(server));
}

export function findProfileIntegration(profile: LoadedProfile, ref: IntegrationRef): Integration {
  const integration = profile.integrations.find(
    (entry) => entry.kind === ref.kind && entry.id === ref.name,
  );

  if (integration === undefined) {
    throw new RpcError(404, `this profile has no ${ref.kind} "${ref.name}"`);
  }

  return integration;
}

/** Deletes a skill or module and its saved config. The caller reloads the profile afterwards. */
export async function removeIntegrationOnDisk(
  profile: LoadedProfile,
  integration: Integration,
): Promise<void> {
  await profileConfigLock.withLock(profile.dir, async () => {
    const parent = await profileSubdir(profile.dir, integrationKindDirs[integration.kind]);

    await rm(join(parent, integration.id), { recursive: true, force: true });

    const { integrationConfig } = await readProfileConfigFile(profile.dir);

    if (integration.id in integrationConfig) {
      const { [integration.id]: _removed, ...rest } = integrationConfig;

      await writeProfileConfigFile(profile.dir, { integrationConfig: rest });
    }
  });
}

export function describeConfigErrors(starterId: string, errors: Record<string, string>): string {
  return Object.entries(errors)
    .map(([key, message]) => `${starterId}.${key}: ${message}`)
    .join("; ");
}

export async function createProfileOnDisk({
  profilesDir,
  starters,
  input,
}: {
  profilesDir: string;
  starters: Starters;
  input: CreateProfileInput;
}): Promise<void> {
  const clash = input.mcpServers.find(({ name }) => input.starters.includes(name));

  if (clash !== undefined) {
    throw new RpcError(400, `the MCP server "${clash.name}" is also picked as a starter`);
  }

  for (const starterId of new Set(input.starters)) {
    const starter = starters.get(starterId);
    const config = input.integrationConfig[starterId] ?? {};
    const parsed =
      starter.kind === "mcp"
        ? resolveMcpStarterServer(starter, config)
        : parseIntegrationConfig(starter, config);

    if (!parsed.ok) {
      throw new RpcError(400, describeConfigErrors(starterId, parsed.errors));
    }
  }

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
    await writeProfileConfigFile(profileDir, profileConfigSchema.parse({}));
    await writeFile(join(profileDir, profileLayout.memory), `# ${input.name}\n`);

    for (const starterId of new Set(input.starters)) {
      const outcome = await starters.add({
        profileDir,
        starterId,
        config: input.integrationConfig[starterId] ?? {},
      });

      if (!outcome.ok) {
        throw new RpcError(400, describeConfigErrors(starterId, outcome.errors));
      }
    }

    for (const { name, server } of input.mcpServers) {
      await writeMcpServerFile(profileDir, name, server);
    }

    await initRepo(profileDir);
    await commitAll(profileDir, "Initialize profile");
  } catch (error) {
    await rm(profileDir, { recursive: true, force: true });
    throw error;
  }
}

export async function updateIntegrationConfigOnDisk(
  profileDir: string,
  integrationConfig: IntegrationConfig,
): Promise<void> {
  await profileConfigLock.withLock(profileDir, async () => {
    const current = await readProfileConfigFile(profileDir);

    await writeProfileConfigFile(profileDir, {
      integrationConfig: { ...current.integrationConfig, ...integrationConfig },
    });
  });
}

export async function deleteProfileOnDisk(profilesDir: string, id: ProfileId): Promise<void> {
  const profileDir = join(profilesDir, id);

  if (!(await pathExists(profileDir))) {
    throw new RpcError(404, `profile "${id}" does not exist`);
  }

  await rm(profileDir, { recursive: true, force: true });
}
