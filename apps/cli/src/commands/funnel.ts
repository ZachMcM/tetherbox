import { readFile } from "node:fs/promises";
import { Argument, type Command } from "commander";
import { readConfig } from "../config.ts";
import { funnelStates, runVmInstaller, type FunnelState } from "../vm-installer.ts";

export function registerFunnel(program: Command, scriptPath: URL): void {
  program
    .command("funnel")
    .description("Turn the public webhook server's Tailscale Funnel on or off")
    .addArgument(new Argument("<state>", "on or off").choices(funnelStates))
    .argument("[ssh-alias]", "SSH alias for the VM, defaults to the saved VM")
    .action(async (state: FunnelState, sshAlias: string | undefined) => {
      const alias = sshAlias ?? (await readConfig())?.sshAlias;

      if (alias === undefined) {
        throw new Error("No Tetherbox VM configured. Pass an SSH alias or run tetherbox install.");
      }

      const script = await readFile(scriptPath, "utf8");

      process.exitCode = await runVmInstaller({ alias, script, step: ["funnel", state] });
    });
}
