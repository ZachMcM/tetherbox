import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AgentProcessRunner } from "../clis/agent-process.ts";

async function git(
  dir: string,
  args: readonly string[],
  runner: AgentProcessRunner,
): Promise<string> {
  const result = await runner.capture(["git", "-c", `safe.directory=${dir}`, ...args], {
    cwd: dir,
    timeoutMs: 120_000,
  });

  if (result.code !== 0) {
    throw new Error(`Git failed in ${dir}: ${result.stderr.trim()}`);
  }

  return result.stdout;
}

export async function initRepo(dir: string, runner: AgentProcessRunner): Promise<void> {
  if (existsSync(join(dir, ".git"))) {
    return;
  }

  await git(dir, ["init", "-q"], runner);
  await git(dir, ["config", "user.name", "Tetherbox"], runner);
  await git(dir, ["config", "user.email", "tetherbox@localhost"], runner);
  await git(dir, ["config", "commit.gpgsign", "false"], runner);
}

export async function commitAll(
  dir: string,
  message: string,
  runner: AgentProcessRunner,
  { allowEmpty = false, paths }: { allowEmpty?: boolean; paths?: readonly string[] } = {},
): Promise<void> {
  const addArgs =
    paths !== undefined
      ? ["add", "--", ...paths]
      : ["add", "-A", "--", ".", ":(exclude,glob)**/node_modules/**"];

  await git(dir, addArgs, runner);

  if (allowEmpty || (await git(dir, ["diff", "--cached", "--name-only"], runner)).trim() !== "") {
    await git(
      dir,
      [
        "commit",
        "-q",
        "--no-verify",
        "--no-gpg-sign",
        ...(allowEmpty ? ["--allow-empty"] : []),
        "-m",
        message,
      ],
      runner,
    );
  }
}
