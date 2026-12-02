import { execFile } from "node:child_process";
import { mkdir, readFile, rmdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import * as p from "@clack/prompts";
import type { Command } from "commander";
import { z } from "zod";
import { readConfig } from "../config.ts";
import { releaseVersionSchema, runVmInstaller } from "../vm-installer.ts";

const npm = promisify(execFile);
const packageName = "@tetherbox/cli";
const stableVersionSchema = z.string().regex(/^\d+\.\d+\.\d+$/);
const manifestSchema = z.object({ version: releaseVersionSchema });

async function runNpm(args: readonly string[]): Promise<string> {
  const windows = process.platform === "win32";
  const { stdout } = await npm(windows ? `npm ${args.join(" ")}` : "npm", windows ? [] : args, {
    shell: windows,
    env: windows ? { ...process.env, NoDefaultCurrentDirectoryInExePath: "1" } : process.env,
  });

  return stdout.trim();
}

async function readInstalledVersion(globalPackage: string): Promise<string | undefined> {
  try {
    const manifest: unknown = JSON.parse(
      await readFile(join(globalPackage, "package.json"), "utf8"),
    );

    return manifestSchema.parse(manifest).version;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

async function updateInstallation({
  alias,
  runningVersion,
  globalPackage,
  signal,
}: {
  alias: string;
  runningVersion: string;
  globalPackage: string;
  signal: AbortSignal;
}): Promise<void> {
  p.intro("Update Tetherbox");
  p.log.step("Checking the latest Tetherbox release");
  const latest = await runNpm([
    "view",
    `${packageName}@latest`,
    "version",
    "--json",
    "--prefer-online",
  ]);
  const version = stableVersionSchema.parse(JSON.parse(latest));
  const installedVersion = await readInstalledVersion(globalPackage);

  for (const currentVersion of [runningVersion, installedVersion]) {
    const currentBase = currentVersion?.replace(/-.+$/, "");

    if (
      currentBase !== undefined &&
      currentBase.localeCompare(version, "en", { numeric: true }) > 0
    ) {
      throw new Error(
        `CLI ${currentVersion} is newer than the latest stable release (${version}).`,
      );
    }
  }

  signal.throwIfAborted();

  if (installedVersion !== version) {
    p.log.step(
      `${installedVersion === undefined ? "Installing" : "Updating"} the global CLI to ${version}`,
    );
    await runNpm([
      "install",
      "--global",
      "--engine-strict",
      "--ignore-scripts",
      `${packageName}@${version}`,
    ]);

    if ((await readInstalledVersion(globalPackage)) !== version) {
      throw new Error(`npm did not install CLI ${version} in ${globalPackage}.`);
    }
  }

  const script = await readFile(join(globalPackage, "install-vm.sh"), "utf8");

  signal.throwIfAborted();
  p.log.step(`Applying Tetherbox ${version} on ${alias}`);
  const code = await runVmInstaller({ alias, script, step: ["update", version] });

  signal.throwIfAborted();

  if (code !== 0) {
    process.exitCode = code;
    p.outro(`CLI ${version} is installed. The VM update failed. Rerun tetherbox update to retry.`);

    return;
  }

  p.outro(`The CLI and ${alias} are on Tetherbox ${version}.`);
}

export function registerUpdate(program: Command): void {
  program
    .command("update")
    .description("Update the global CLI and the configured VM to the latest release")
    .action(async () => {
      const config = await readConfig();

      if (config === undefined) {
        throw new Error("No Tetherbox VM configured. Run tetherbox install first.");
      }

      const root = await runNpm(["root", "--global"]);

      if (!isAbsolute(root)) {
        throw new Error("npm did not return an absolute global package directory.");
      }

      const lock = join(root, ".tetherbox-update.lock");

      await mkdir(root, { recursive: true });

      const cancellation = new AbortController();
      let locked = false;
      const stop = (signal: "SIGINT" | "SIGTERM") => {
        if (!cancellation.signal.aborted) {
          p.log.warn("Stopping after the current command finishes.");
          process.exitCode = signal === "SIGINT" ? 130 : 143;
          cancellation.abort();
        }
      };

      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);

      try {
        await mkdir(lock);
        locked = true;
        cancellation.signal.throwIfAborted();
        await updateInstallation({
          alias: config.sshAlias,
          runningVersion: releaseVersionSchema.parse(program.version()),
          globalPackage: join(root, packageName),
          signal: cancellation.signal,
        });
      } catch (error) {
        if (cancellation.signal.aborted) {
          p.cancel("Update interrupted. Rerun tetherbox update to check both versions.");
        } else if (
          !locked &&
          error instanceof Error &&
          "code" in error &&
          error.code === "EEXIST"
        ) {
          throw new Error(
            `Another Tetherbox update holds ${lock}. If that process has exited, remove the empty lock directory and retry.`,
            { cause: error },
          );
        } else {
          throw error;
        }
      } finally {
        try {
          if (locked) {
            await rmdir(lock);
          }
        } finally {
          process.off("SIGINT", stop);
          process.off("SIGTERM", stop);
        }
      }
    });
}
