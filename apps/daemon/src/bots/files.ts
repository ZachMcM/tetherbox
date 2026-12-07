import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { botLayout, RpcError, type CreateBotInput, type BotId } from "@tetherbox/core";
import type { AgentProcessRunner } from "../clis/agent-process.ts";
import { pathExists } from "../file-store.ts";
import { commitAll, initRepo } from "./git-repo.ts";

export async function createBotOnDisk({
  botsDir,
  input,
  runner,
}: {
  botsDir: string;
  input: CreateBotInput;
  runner: AgentProcessRunner;
}): Promise<void> {
  const botDir = join(botsDir, input.id);

  await mkdir(botsDir, { recursive: true });

  if (await pathExists(botDir)) {
    throw new RpcError(409, `bot "${input.id}" already exists at ${botDir}`);
  }

  const created = await runner.capture(["/bin/mkdir", "--", botDir]);

  if (created.code !== 0) {
    if (await pathExists(botDir)) {
      throw new RpcError(409, `bot "${input.id}" already exists at ${botDir}`);
    }

    throw new Error(`Failed to create bot directory ${botDir}: ${created.stderr.trim()}`);
  }

  try {
    await writeFile(join(botDir, botLayout.memory), `# ${input.name}\n`);
    await initRepo(botDir, runner);
    await commitAll(botDir, "Initialize bot", runner, { paths: [botLayout.memory] });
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
