import type { Command } from "commander";
import { readConfig } from "../config.ts";
import { runRemote } from "../remote.ts";

export function registerSsh(program: Command): void {
  program
    .command("ssh")
    .description("Open a shell on the Tetherbox VM, or run a command there")
    .argument("[command...]", "command to run instead of a shell")
    .passThroughOptions()
    .action(async (command: string[]) => {
      const config = await readConfig();

      if (config === undefined) {
        throw new Error('No Tetherbox VM configured. Run "tetherbox install" first.');
      }

      process.exitCode = await runRemote(config.sshAlias, command);
    });
}
