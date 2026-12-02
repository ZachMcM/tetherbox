import { z } from "zod";
import { runRemote } from "./remote.ts";

export const releaseVersionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);

type InstallerStep =
  | [phase: "install" | "update", version: string]
  | [phase: "network", version: string, exposure: "private" | "funnel"];

export function runVmInstaller({
  alias,
  script,
  step,
}: {
  alias: string;
  script: string;
  step: InstallerStep;
}): Promise<number> {
  return runRemote(alias, ["sudo", "--", "/bin/sh", "-c", script, "tetherbox-install", ...step]);
}
