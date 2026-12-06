import { execFile } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  rmdir,
  symlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import * as p from "@clack/prompts";
import { Option, type Command } from "commander";
import { z } from "zod";
import { readConfig } from "../config.ts";
import {
  cliArchiveName,
  compareVersions,
  defaultReleasesApiUrl,
  defaultReleasesBaseUrl,
  parseSha256Sum,
  resolveTargetVersion,
  verifySha256,
  type ReleaseTarget,
} from "../releases.ts";
import { releaseVersionSchema, runVmInstaller } from "../vm-installer.ts";

const execFileAsync = promisify(execFile);
const manifestSchema = z.object({ version: releaseVersionSchema });

function nonEmptyEnv(value: string | undefined): string | undefined {
  return value !== undefined && value !== "" ? value : undefined;
}

function resolveInstallDir(): string {
  return (
    nonEmptyEnv(process.env.TETHERBOX_INSTALL_DIR) ??
    join(nonEmptyEnv(process.env.XDG_DATA_HOME) ?? join(homedir(), ".local", "share"), "tetherbox")
  );
}

function resolveBinDir(): string {
  return nonEmptyEnv(process.env.TETHERBOX_BIN_DIR) ?? join(homedir(), ".local", "bin");
}

function resolveReleasesBaseUrl(): string {
  return (nonEmptyEnv(process.env.TETHERBOX_RELEASE_BASE_URL) ?? defaultReleasesBaseUrl).replace(
    /\/+$/,
    "",
  );
}

function resolveReleasesApiUrl(): string {
  return (nonEmptyEnv(process.env.TETHERBOX_RELEASE_API_URL) ?? defaultReleasesApiUrl).replace(
    /\/+$/,
    "",
  );
}

async function readInstalledVersion(currentDir: string): Promise<string | undefined> {
  try {
    const manifest: unknown = JSON.parse(await readFile(join(currentDir, "package.json"), "utf8"));

    return manifestSchema.parse(manifest).version;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  }
}

async function replaceSymlink(target: string, linkPath: string): Promise<void> {
  const tempLink = join(
    dirname(linkPath),
    `.${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );

  await symlink(target, tempLink);
  try {
    await rename(tempLink, linkPath);
  } catch (error) {
    await rm(tempLink, { force: true });
    throw error;
  }
}

async function downloadText(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`Failed to download ${url} (HTTP ${response.status}).`);
  }

  return response.text();
}

async function downloadBytes(url: string, signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`Failed to download ${url} (HTTP ${response.status}).`);
  }

  return new Uint8Array(await response.arrayBuffer());
}

async function installCliRelease({
  version,
  installDir,
  binDir,
  releasesBaseUrl,
  signal,
}: {
  version: string;
  installDir: string;
  binDir: string;
  releasesBaseUrl: string;
  signal: AbortSignal;
}): Promise<void> {
  const downloadBase = `${releasesBaseUrl}/download/v${version}`;
  const [archiveBytes, checksumsText] = await Promise.all([
    downloadBytes(`${downloadBase}/${cliArchiveName}`, signal),
    downloadText(`${downloadBase}/SHA256SUMS`, signal),
  ]);

  const expectedHash = parseSha256Sum(checksumsText, cliArchiveName);

  verifySha256(archiveBytes, expectedHash, cliArchiveName);

  await mkdir(installDir, { recursive: true });
  const stage = await mkdtemp(join(installDir, ".update-stage-"));

  try {
    const archivePath = join(stage, cliArchiveName);
    const extractDir = join(stage, "cli");

    await writeFile(archivePath, archiveBytes);
    await mkdir(extractDir, { recursive: true });
    await execFileAsync("tar", ["-xzf", archivePath, "--no-same-owner", "-C", extractDir]);
    await chmod(join(extractDir, "dist", "main.mjs"), 0o755);

    const extractedVersion = await readInstalledVersion(extractDir);

    if (extractedVersion !== version) {
      throw new Error(
        `Downloaded CLI reported version ${extractedVersion ?? "unknown"} instead of ${version}.`,
      );
    }

    const releasesDir = join(installDir, "releases");
    const releaseDir = join(releasesDir, version);
    const currentLink = join(installDir, "current");

    await mkdir(releasesDir, { recursive: true });
    await mkdir(binDir, { recursive: true });
    await rm(releaseDir, { recursive: true, force: true });
    await rename(extractDir, releaseDir);
    await replaceSymlink(releaseDir, currentLink);
    await replaceSymlink(join(currentLink, "dist", "main.mjs"), join(binDir, "tetherbox"));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

function resolveReleaseTarget(options: { version?: string; prerelease?: boolean }): ReleaseTarget {
  if (options.version !== undefined) {
    return { kind: "version", version: options.version };
  }

  if (options.prerelease === true) {
    return { kind: "prerelease" };
  }

  return { kind: "stable" };
}

function targetStepMessage(target: ReleaseTarget): string {
  switch (target.kind) {
    case "stable":
      return "Checking the latest Tetherbox release";
    case "prerelease":
      return "Checking the latest Tetherbox release (including prereleases)";
    case "version":
      return `Preparing Tetherbox ${target.version}`;
    default: {
      const exhaustive: never = target;

      return exhaustive;
    }
  }
}

function retryCommand(target: ReleaseTarget): string {
  switch (target.kind) {
    case "stable":
      return "tetherbox update";
    case "prerelease":
      return "tetherbox update --prerelease";
    case "version":
      return `tetherbox update --version ${target.version}`;
    default: {
      const exhaustive: never = target;

      return exhaustive;
    }
  }
}

async function updateInstallation({
  alias,
  runningVersion,
  target,
  installDir,
  binDir,
  releasesBaseUrl,
  releasesApiUrl,
  signal,
}: {
  alias: string;
  runningVersion: string;
  target: ReleaseTarget;
  installDir: string;
  binDir: string;
  releasesBaseUrl: string;
  releasesApiUrl: string;
  signal: AbortSignal;
}): Promise<void> {
  p.intro("Update Tetherbox");
  p.log.step(targetStepMessage(target));
  const version = await resolveTargetVersion({
    target,
    releasesBaseUrl,
    releasesApiUrl,
    signal,
  });
  const currentLink = join(installDir, "current");
  const installedVersion = await readInstalledVersion(currentLink);

  for (const currentVersion of [runningVersion, installedVersion]) {
    if (currentVersion !== undefined && compareVersions(currentVersion, version) > 0) {
      const hint =
        target.kind === "stable" && currentVersion.includes("-")
          ? " Pass --prerelease to check release candidates."
          : "";

      throw new Error(
        `CLI ${currentVersion} is newer than the target release (${version}).${hint}`,
      );
    }
  }

  signal.throwIfAborted();

  if (installedVersion !== version) {
    p.log.step(`${installedVersion === undefined ? "Installing" : "Updating"} CLI to ${version}`);
    await installCliRelease({
      version,
      installDir,
      binDir,
      releasesBaseUrl,
      signal,
    });

    if ((await readInstalledVersion(currentLink)) !== version) {
      throw new Error(`CLI ${version} was not installed in ${currentLink}.`);
    }
  }

  const script = await readFile(join(currentLink, "install-vm.sh"), "utf8");

  signal.throwIfAborted();
  p.log.step(`Applying Tetherbox ${version} on ${alias}`);
  const code = await runVmInstaller({ alias, script, step: ["update", version] });

  signal.throwIfAborted();

  if (code !== 0) {
    process.exitCode = code;
    p.outro(
      `CLI ${version} is installed. The VM update failed. Rerun ${retryCommand(target)} to retry.`,
    );

    return;
  }

  p.outro(`The CLI and ${alias} are on Tetherbox ${version}.`);
}

export function registerUpdate(program: Command): void {
  program
    .command("update")
    .description("Update the CLI and the configured VM to the latest release")
    .addOption(
      new Option(
        "--version <version>",
        "Install a specific release version (for example, 0.1.0-rc.1)",
      ).conflicts("prerelease"),
    )
    .addOption(
      new Option(
        "--prerelease",
        "Include prerelease versions such as release candidates",
      ).conflicts("version"),
    )
    .action(async (options: { version?: string; prerelease?: boolean }) => {
      const config = await readConfig();

      if (config === undefined) {
        throw new Error("No Tetherbox VM configured. Run tetherbox install first.");
      }

      const target = resolveReleaseTarget(options);
      const installDir = resolveInstallDir();
      const binDir = resolveBinDir();
      const lock = join(installDir, ".update.lock");

      await mkdir(installDir, { recursive: true });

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
          target,
          installDir,
          binDir,
          releasesBaseUrl: resolveReleasesBaseUrl(),
          releasesApiUrl: resolveReleasesApiUrl(),
          signal: cancellation.signal,
        });
      } catch (error) {
        if (cancellation.signal.aborted) {
          p.cancel(`Update interrupted. Rerun ${retryCommand(target)} to check both versions.`);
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
