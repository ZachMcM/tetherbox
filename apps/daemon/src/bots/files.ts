import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { botLayout, RpcError, type CreateBotInput, type BotId } from "@tetherbox/core";
import { isAlreadyExists, pathExists } from "../file-store.ts";
import { commitAll, initRepo } from "./git-repo.ts";

export async function createBotOnDisk({
  botsDir,
  input,
}: {
  botsDir: string;
  input: CreateBotInput;
}): Promise<void> {
  const botDir = join(botsDir, input.id);

  await mkdir(botsDir, { recursive: true });

  try {
    await mkdir(botDir);
  } catch (error) {
    if (isAlreadyExists(error)) {
      throw new RpcError(409, `bot "${input.id}" already exists at ${botDir}`);
    }

    throw error;
  }

  try {
    await writeFile(join(botDir, botLayout.memory), `# ${input.name}\n`);
    await initRepo(botDir);
    await commitAll(botDir, "Initialize bot", undefined, { paths: [botLayout.memory] });
  } catch (error) {
    await rm(botDir, { recursive: true, force: true });
    throw error;
  }
}

export async function deleteBotOnDisk(botsDir: string, id: BotId): Promise<void> {
  const botDir = join(botsDir, id);

  if (!(await pathExists(botDir))) {
    throw new RpcError(404, `bot "${id}" does not exist`);
  }

  await rm(botDir, { recursive: true, force: true });
}
