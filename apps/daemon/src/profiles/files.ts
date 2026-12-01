import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { profileLayout, RpcError, type CreateProfileInput, type ProfileId } from "@tetherbox/core";
import { isAlreadyExists, pathExists } from "../file-store.ts";
import { commitAll, initRepo } from "./git-repo.ts";

export async function managedSubdir(root: string, name: string): Promise<string> {
  const dir = join(root, name);

  await mkdir(dir, { recursive: true });

  if ((await realpath(dir)) !== join(await realpath(root), name)) {
    throw new RpcError(409, `${dir} must be a directory inside ${root}`);
  }

  return dir;
}

export function describeConfigErrors(starterId: string, errors: Record<string, string>): string {
  return Object.entries(errors)
    .map(([key, message]) => `${starterId}.${key}: ${message}`)
    .join("; ");
}

export async function createProfileOnDisk({
  profilesDir,
  input,
}: {
  profilesDir: string;
  input: CreateProfileInput;
}): Promise<void> {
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
    await writeFile(join(profileDir, profileLayout.memory), "# " + input.name + "\n");
    await initRepo(profileDir);
    await commitAll(profileDir, "Initialize profile");
  } catch (error) {
    await rm(profileDir, { recursive: true, force: true });
    throw error;
  }
}

export async function deleteProfileOnDisk(profilesDir: string, id: ProfileId): Promise<void> {
  const profileDir = join(profilesDir, id);

  if (!(await pathExists(profileDir))) {
    throw new RpcError(404, `profile "${id}" does not exist`);
  }

  await rm(profileDir, { recursive: true, force: true });
}
