import { join } from "node:path";
import {
  jobKindDirs,
  RpcError,
  type CronJob,
  type EntryName,
  type ProfileId,
  type Webhook,
} from "@tetherbox/core";
import { pathExists, replaceFile } from "../file-store.ts";
import { profileSubdir } from "./files.ts";
import type { LoadedProfile, ProfileRegistry } from "./registry.ts";

export type CatalogJob =
  | { kind: "cron"; catalogId: string; name: EntryName; profileId: ProfileId; job: CronJob }
  | { kind: "webhook"; catalogId: string; name: EntryName; profileId: ProfileId; job: Webhook };

function jobsOf(profile: LoadedProfile): CatalogJob[] {
  return [
    ...[...profile.cron].map(([name, job]) => ({
      kind: "cron" as const,
      catalogId: `${profile.id}/cron/${name}`,
      name,
      profileId: profile.id,
      job,
    })),
    ...[...profile.webhooks].map(([name, job]) => ({
      kind: "webhook" as const,
      catalogId: `${profile.id}/webhook/${name}`,
      name,
      profileId: profile.id,
      job,
    })),
  ];
}

export function catalogJobs(registry: ProfileRegistry): CatalogJob[] {
  return registry.all().flatMap(jobsOf);
}

export function hasJob(profile: LoadedProfile, job: Pick<CatalogJob, "kind" | "name">): boolean {
  return (job.kind === "cron" ? profile.cron : profile.webhooks).has(job.name);
}

/**
 * Copies a cron job or webhook file from another profile. A cron job drops its `sessionId`,
 * because that session belongs to the source profile; runs in the copy start fresh sessions.
 */
export async function copyJob({
  job,
  target,
}: {
  job: CatalogJob;
  target: LoadedProfile;
}): Promise<void> {
  if (job.profileId === target.id) {
    throw new RpcError(409, `"${job.name}" is already in this profile`);
  }

  const path = join(await profileSubdir(target.dir, jobKindDirs[job.kind]), `${job.name}.json`);

  if (await pathExists(path)) {
    throw new RpcError(409, `a ${job.kind} named "${job.name}" already exists; remove it first`);
  }

  const content = job.kind === "cron" ? { ...job.job, sessionId: undefined } : job.job;

  await replaceFile(path, `${JSON.stringify(content, null, 2)}\n`);
}
