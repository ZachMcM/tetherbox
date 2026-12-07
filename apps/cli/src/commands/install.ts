import { readFile } from "node:fs/promises";
import * as p from "@clack/prompts";
import type { Command } from "commander";
import { z } from "zod";
import { readConfig, writeConfig } from "../config.ts";
import { captureRemote } from "../remote.ts";
import { releaseVersionSchema, runVmInstaller } from "../vm-installer.ts";

const docs = "https://github.com/ZachMcM/tetherbox/blob/main/docs";
const aliasSchema = z
  .string()
  .trim()
  .regex(/^[^-\s][^\s]*$/);
const probeSchema = z.tuple(
  [
    z.string().regex(/^[a-z0-9._-]+$/),
    z.enum(["x64", "arm64"]),
    z.union([releaseVersionSchema, z.literal("")]),
    z.enum(["present", "missing"]),
  ],
  z.string().regex(/^[a-z0-9][a-z0-9+.-]+$/),
);

interface InstallOptions {
  yes?: boolean;
  funnel?: boolean;
  egress?: boolean;
}

async function checkVm(
  script: string,
  options: { alias: string | undefined; savedAlias: string | undefined; interactive: boolean },
) {
  let alias = options.alias;

  while (true) {
    const entered =
      alias ??
      (await p.text({
        message: "SSH alias for your Linux VM",
        ...(options.savedAlias === undefined
          ? {}
          : { placeholder: options.savedAlias, defaultValue: options.savedAlias }),
        validate: (value) =>
          aliasSchema.safeParse(value || options.savedAlias).success
            ? undefined
            : "Enter an SSH alias without spaces.",
      }));

    if (p.isCancel(entered)) {
      return;
    }

    const parsed = aliasSchema.safeParse(entered);

    if (!parsed.success) {
      throw new Error("Enter an SSH alias without spaces or a leading dash.");
    }

    const target = parsed.data;

    p.log.step(`Checking SSH and VM prerequisites on ${target}`);
    const { code, stdout } = await captureRemote(target, [
      "/bin/sh",
      "-c",
      script,
      "tetherbox-install",
      "probe",
    ]);

    if (code === 0) {
      const lines = stdout.trimEnd().split(/\r?\n/);
      const marker = lines.lastIndexOf("tetherbox-probe");
      const result = probeSchema.safeParse(marker === -1 ? [] : lines.slice(marker + 1));

      if (!result.success) {
        throw new Error(
          `The VM returned an unexpected prerequisite report. See ${docs}/troubleshooting.md.`,
        );
      }

      return { target, report: result.data };
    }

    p.log.warn(
      code === 255
        ? `SSH connection failed. See ${docs}/ssh.md.`
        : `The VM needs attention before setup can continue. See ${docs}/troubleshooting.md.`,
    );
    if (!options.interactive) {
      process.exitCode = code;

      return;
    }

    const next = await p.select({
      message: "How do you want to continue?",
      options: [
        { value: "retry", label: `Retry ${target}` },
        { value: "change", label: "Enter another SSH alias" },
        { value: "stop", label: "Exit setup" },
      ],
    });

    if (p.isCancel(next) || next === "stop") {
      return;
    }

    alias = next === "retry" ? target : undefined;
  }
}

export function registerInstall(program: Command, scriptPath: URL): void {
  program
    .command("install")
    .alias("setup")
    .description("Install or update Tetherbox on a Linux VM over SSH")
    .argument("[ssh-alias]", "SSH alias for the VM")
    .option("--yes", "Apply the installation plan without confirmation")
    .option("--funnel", "Expose the public webhook server using Tailscale Funnel")
    .option("--egress", "Restrict the agent user's outbound network to an allowlist")
    .action(async (sshAlias: string | undefined, options: InstallOptions) => {
      const version = releaseVersionSchema.parse(program.version());
      const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
      const config = sshAlias === undefined ? await readConfig() : undefined;
      const initialAlias = sshAlias ?? (interactive ? undefined : config?.sshAlias);

      if (!interactive && (!options.yes || initialAlias === undefined)) {
        throw new Error(
          "In a non-interactive shell, use tetherbox install --yes with an SSH alias or a saved VM.",
        );
      }

      p.intro(`Tetherbox ${version}`);
      const script = await readFile(scriptPath, "utf8");
      const vm = await checkVm(script, {
        alias: initialAlias,
        savedAlias: config?.sshAlias,
        interactive,
      });

      if (vm === undefined) {
        p.cancel("Setup stopped.");

        return;
      }

      const {
        target,
        report: [distro, arch, current, tailscale, ...packages],
      } = vm;
      const action =
        current === "" ? "Install" : current === version ? "Verify" : `Replace ${current} with`;

      p.log.info(`${action} Tetherbox ${version} on ${target} (${distro}, ${arch}).`);
      if (packages.length > 0) {
        p.log.info(`Install VM packages: ${packages.join(", ")}.`);
      }

      p.log.info("Fetch the VM runtime from GitHub Releases and provision Node.js 24 as needed.");

      if (tailscale === "missing") {
        p.log.info("Install Tailscale on the VM.");
      }

      let funnel = options.funnel === true;

      if (!funnel && !options.yes) {
        const enable = await p.confirm({
          message:
            "Turn on public webhooks with Tailscale Funnel? Webhooks, Sendblue, and faster Telegram delivery need it.",
          initialValue: false,
        });

        if (p.isCancel(enable)) {
          p.cancel("Setup stopped before changing the VM.");

          return;
        }

        funnel = enable;
      }

      p.log.info(
        funnel
          ? "Set up private Tailscale access and public webhooks."
          : "Set up private Tailscale access. Run tetherbox funnel on later to enable public webhooks.",
      );

      let egress = options.egress === true;

      if (!egress && !options.yes) {
        const enable = await p.confirm({
          message:
            "Restrict the agent's outbound network to an allowlist? web_fetch, CLI skills, and CLI installs then reach only the hosts you list.",
          initialValue: false,
        });

        if (p.isCancel(enable)) {
          p.cancel("Setup stopped before changing the VM.");

          return;
        }

        egress = enable;
      }

      p.log.info(
        egress
          ? "Restrict agent network egress to /etc/tetherbox/egress-allowlist with nftables."
          : "Leave agent network egress as it is. Run tetherbox egress on later to restrict it.",
      );

      if (!options.yes) {
        const proceed = await p.confirm({ message: "Apply this plan to the VM?" });

        if (p.isCancel(proceed) || !proceed) {
          p.cancel("Setup stopped before changing the VM.");

          return;
        }
      }

      p.log.step("Installing and verifying the Tetherbox service");
      const installCode = await runVmInstaller({
        alias: target,
        script,
        step: ["install", version],
      });

      if (installCode !== 0) {
        process.exitCode = installCode;
        p.outro(`The service step failed. See ${docs}/troubleshooting.md.`);

        return;
      }

      p.log.success("The Tetherbox service is running.");
      p.log.step("Checking Tailscale and configuring HTTPS");
      p.log.info(
        `If Tailscale prints a sign-in link, open it on your workstation. See ${docs}/tailscale.md.`,
      );
      const networkCode = await runVmInstaller({
        alias: target,
        script,
        step: ["network", version, funnel ? "funnel" : "private"],
      });

      if (networkCode !== 0) {
        process.exitCode = networkCode;
        p.outro(
          "Tetherbox is installed. Rerun setup for this VM to finish Tailscale configuration.",
        );

        return;
      }

      if (egress) {
        p.log.step("Restricting agent network egress");
        const egressCode = await runVmInstaller({
          alias: target,
          script,
          step: ["egress", "on"],
        });

        if (egressCode !== 0) {
          process.exitCode = egressCode;
          p.log.warn("Agent egress is not restricted. Run tetherbox egress on to retry.");
        }
      }

      await writeConfig({ sshAlias: target });
      p.outro("Open the app URL above and sign in with the app token.");
    });
}
