import { readFile } from "node:fs/promises";
import * as p from "@clack/prompts";
import type { Command } from "commander";
import { readConfig, writeConfig } from "../config.ts";
import { runRemote } from "../remote.ts";

export function registerInstall(program: Command, scriptPath: URL): void {
  program
    .command("install")
    .alias("setup")
    .description("Install or update Tetherbox on a Linux VM over SSH")
    .argument("[ssh-alias]", "SSH alias for the VM")
    .option("--funnel", "Expose the public webhook server using Tailscale Funnel")
    .action(async (sshAlias: string | undefined, options: { funnel?: boolean }) => {
      p.intro(`Tetherbox ${program.version()}`);

      const config = sshAlias === undefined ? await readConfig() : undefined;
      const alias =
        sshAlias ??
        (await p.text({
          message: "SSH alias for your Linux VM",
          ...(config === undefined ? {} : { defaultValue: config.sshAlias }),
          validate: (value) => (value?.trim() ? undefined : "An SSH alias is required"),
        }));

      if (p.isCancel(alias)) {
        p.cancel("Installation cancelled.");

        return;
      }

      const target = alias.trim();

      if (target === "" || target.startsWith("-") || /\s/.test(target)) {
        throw new Error("Enter an SSH alias without spaces or a leading dash.");
      }

      const version = program.version();

      if (version === undefined || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
        throw new Error("Tetherbox needs a release version to install the VM runtime.");
      }

      const script = await readFile(scriptPath, "utf8");

      p.log.info(`Connecting to ${target}. SSH, sudo, and Tailscale may prompt you to sign in.`);
      const code = await runRemote(target, [
        "sudo",
        "--",
        "/bin/sh",
        "-c",
        script,
        "tetherbox-install",
        version,
        options.funnel ? "funnel" : "private",
      ]);

      if (code !== 0) {
        process.exitCode = code;
        p.outro(`Installation stopped on ${target}. Rerun tetherbox install to retry.`);

        return;
      }

      await writeConfig({ sshAlias: target });
      p.outro(`Open the app URL above and sign in with the app token.`);
    });
}
