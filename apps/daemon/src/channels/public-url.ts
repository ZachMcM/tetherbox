import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { DaemonConfig } from "../config.ts";

const publicUrlSchema = z.url({ protocol: /^https$/ });

/** The VM installer writes this file when it turns Tailscale Funnel on and removes it when off. */
export function publicUrlFile(dataDir: string): string {
  return join(dataDir, "public-url");
}

export async function readPublicUrl(
  config: Pick<DaemonConfig, "dataDir" | "publicUrl">,
): Promise<string | undefined> {
  if (config.publicUrl !== undefined) {
    return config.publicUrl.replace(/\/+$/, "");
  }

  try {
    const parsed = publicUrlSchema.safeParse(
      (await readFile(publicUrlFile(config.dataDir), "utf8")).trim(),
    );

    return parsed.success ? parsed.data.replace(/\/+$/, "") : undefined;
  } catch {
    return undefined;
  }
}
