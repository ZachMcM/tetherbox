import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { botIdSchema, botLayout, RpcError } from "@tetherbox/core";
import { AgentProcessRunner } from "../clis/agent-process.ts";
import { createBotOnDisk } from "./files.ts";

class RecordingRunner extends AgentProcessRunner {
  readonly commands: string[][] = [];

  constructor() {
    super(undefined);
  }

  override capture(
    command: readonly string[],
    options?: Parameters<AgentProcessRunner["capture"]>[1],
  ) {
    this.commands.push([...command]);

    return super.capture(command, options);
  }
}

test("createBotOnDisk creates the bot directory and initializes git via the agent runner", async () => {
  const root = await mkdtemp(join(tmpdir(), "tetherbox-bot-files-"));
  const botsDir = join(root, "bots");
  const runner = new RecordingRunner();
  const id = botIdSchema.parse("work");
  const botDir = join(botsDir, id);

  try {
    await createBotOnDisk({
      botsDir,
      input: { id, name: "Work" },
      runner,
    });

    assert.equal(await readFile(join(botDir, botLayout.memory), "utf8"), "# Work\n");
    assert.deepEqual(runner.commands[0], ["/bin/mkdir", "--", botDir]);
    assert.ok(runner.commands.some((cmd) => cmd[0] === "git" && cmd.includes("init")));
    assert.ok(runner.commands.some((cmd) => cmd[0] === "git" && cmd.includes("commit")));

    const log = await runner.capture(["git", "log", "--format=%s", "-n", "1"], { cwd: botDir });

    assert.equal(log.code, 0);
    assert.equal(log.stdout.trim(), "Initialize bot");

    const commandsBeforeDuplicate = runner.commands.length;

    await assert.rejects(
      createBotOnDisk({
        botsDir,
        input: { id, name: "Work" },
        runner,
      }),
      (error: unknown) => error instanceof RpcError && error.status === 409,
    );
    assert.equal(runner.commands.length, commandsBeforeDuplicate);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
