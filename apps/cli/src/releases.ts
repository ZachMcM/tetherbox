import { createHash } from "node:crypto";
import { z } from "zod";
import { releaseVersionSchema } from "./vm-installer.ts";

export const defaultReleasesBaseUrl = "https://github.com/ZachMcM/tetherbox/releases";
export const defaultReleasesApiUrl = "https://api.github.com/repos/ZachMcM/tetherbox/releases";
export const cliArchiveName = "tetherbox-cli.tar.gz";

const githubReleasesSchema = z.array(
  z.object({
    tag_name: z.string(),
    draft: z.boolean(),
  }),
);

function compareIdentifiers(a: string, b: string): number {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);

  if (aNumeric && bNumeric) {
    return Number(a) - Number(b);
  }

  if (aNumeric !== bNumeric) {
    return aNumeric ? -1 : 1;
  }

  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareVersions(a: string, b: string): number {
  const [aCore = "", aPre] = a.split(/-(.*)/s);
  const [bCore = "", bPre] = b.split(/-(.*)/s);
  const aParts = aCore.split(".").map(Number);
  const bParts = bCore.split(".").map(Number);

  for (let i = 0; i < 3; i++) {
    const diff = (aParts[i] ?? 0) - (bParts[i] ?? 0);

    if (diff !== 0) {
      return diff;
    }
  }

  if (aPre === undefined || bPre === undefined) {
    return aPre === bPre ? 0 : aPre === undefined ? 1 : -1;
  }

  const aIds = aPre.split(".");
  const bIds = bPre.split(".");

  for (let i = 0; i < Math.min(aIds.length, bIds.length); i++) {
    const diff = compareIdentifiers(aIds[i] ?? "", bIds[i] ?? "");

    if (diff !== 0) {
      return diff;
    }
  }

  return aIds.length - bIds.length;
}

export function parseReleaseTagFromUrl(url: string): string {
  const match = /\/releases\/tag\/v([^/?#]+)$/.exec(url);

  if (match?.[1] === undefined) {
    throw new Error(`Could not resolve a release version from ${url}.`);
  }

  return releaseVersionSchema.parse(match[1]);
}

export function parseSha256Sum(checksumsText: string, fileName: string): string {
  for (const rawLine of checksumsText.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(rawLine.trim());

    if (match?.[1] !== undefined && match[2] === fileName) {
      return match[1].toLowerCase();
    }
  }

  throw new Error(`Checksum for ${fileName} was not found in SHA256SUMS.`);
}

export function verifySha256(bytes: Uint8Array, expectedHex: string, fileName: string): void {
  const actual = createHash("sha256").update(bytes).digest("hex");

  if (actual !== expectedHex.toLowerCase()) {
    throw new Error(`Checksum mismatch for ${fileName}.`);
  }
}

export async function fetchLatestStableVersion({
  releasesBaseUrl,
  signal,
}: {
  releasesBaseUrl: string;
  signal?: AbortSignal | undefined;
}): Promise<string> {
  const latestUrl = `${releasesBaseUrl.replace(/\/+$/, "")}/latest`;
  const response = await fetch(latestUrl, {
    redirect: "manual",
    ...(signal === undefined ? {} : { signal }),
  });

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");

    if (location !== null) {
      return parseReleaseTagFromUrl(new URL(location, latestUrl).toString());
    }
  }

  if (response.ok) {
    return parseReleaseTagFromUrl(response.url);
  }

  throw new Error(`Could not check the latest Tetherbox release (HTTP ${response.status}).`);
}

export async function fetchLatestPrereleaseVersion({
  releasesApiUrl,
  signal,
}: {
  releasesApiUrl: string;
  signal?: AbortSignal | undefined;
}): Promise<string | undefined> {
  const url = new URL(releasesApiUrl);

  url.searchParams.set("per_page", "20");

  const response = await fetch(url, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "tetherbox-cli",
    },
    ...(signal === undefined ? {} : { signal }),
  });

  if (!response.ok) {
    return undefined;
  }

  const releases = githubReleasesSchema.parse(await response.json());
  let newest: string | undefined;

  for (const release of releases) {
    if (release.draft || !release.tag_name.startsWith("v")) {
      continue;
    }

    const parsed = releaseVersionSchema.safeParse(release.tag_name.slice(1));

    if (!parsed.success) {
      continue;
    }

    if (newest === undefined || compareVersions(parsed.data, newest) > 0) {
      newest = parsed.data;
    }
  }

  return newest;
}

export async function resolveTargetVersion({
  runningVersion,
  requestedVersion,
  releasesBaseUrl,
  releasesApiUrl,
  signal,
}: {
  runningVersion: string;
  requestedVersion?: string | undefined;
  releasesBaseUrl: string;
  releasesApiUrl: string;
  signal?: AbortSignal | undefined;
}): Promise<string> {
  if (requestedVersion !== undefined) {
    return releaseVersionSchema.parse(requestedVersion.replace(/^v/, ""));
  }

  if (!runningVersion.includes("-")) {
    return fetchLatestStableVersion({ releasesBaseUrl, signal });
  }

  const [stableResult, prereleaseResult] = await Promise.allSettled([
    fetchLatestStableVersion({ releasesBaseUrl, signal }),
    fetchLatestPrereleaseVersion({ releasesApiUrl, signal }),
  ]);
  const latestStable = stableResult.status === "fulfilled" ? stableResult.value : undefined;
  const latestAny = prereleaseResult.status === "fulfilled" ? prereleaseResult.value : undefined;

  if (latestStable !== undefined && latestAny !== undefined) {
    return compareVersions(latestAny, latestStable) > 0 ? latestAny : latestStable;
  }

  if (latestAny !== undefined) {
    return latestAny;
  }

  if (latestStable !== undefined) {
    return latestStable;
  }

  if (stableResult.status === "rejected") {
    throw stableResult.reason;
  }

  throw new Error(`Could not resolve a release version from ${releasesBaseUrl}.`);
}
