import { readFile } from "node:fs/promises";
import { Argument, type Command } from "commander";
import { readConfig } from "../config.ts";
import { egressStates, runVmInstaller, type EgressState } from "../vm-installer.ts";

export function registerEgress(program: Command, scriptPath: URL): void {
  program
    .command("egress")
    .description(
      "Restrict the agent user's outbound network to /etc/tetherbox/egress-allowlist, lift the restriction, or show it",
    )
    .addArgument(new Argument("<state>", "on, off, or status").choices(egressStates))
    .argument("[ssh-alias]", "SSH alias for the VM, defaults to the saved VM")
    .action(async (state: EgressState, sshAlias: string | undefined) => {
      const alias = sshAlias ?? (await readConfig())?.sshAlias;

      if (alias === undefined) {
        throw new Error("No Tetherbox VM configured. Pass an SSH alias or run tetherbox install.");
      }

      const script = await readFile(scriptPath, "utf8");

      process.exitCode = await runVmInstaller({ alias, script, step: ["egress", state] });
    });
}
