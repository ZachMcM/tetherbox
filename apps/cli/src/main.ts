#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { z } from "zod";
import { registerEgress } from "./commands/egress.ts";
import { registerFunnel } from "./commands/funnel.ts";
import { registerInstall } from "./commands/install.ts";
import { registerSsh } from "./commands/ssh.ts";
import { registerUpdate } from "./commands/update.ts";

const { version } = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")));

const program = new Command("tetherbox")
  .description("Install and operate a remote Tetherbox VM")
  .version(version)
  .enablePositionalOptions();

const installerScript = new URL("../install-vm.sh", import.meta.url);

registerInstall(program, installerScript);
registerFunnel(program, installerScript);
registerEgress(program, installerScript);
registerSsh(program);
registerUpdate(program);

try {
  await program.parseAsync();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
