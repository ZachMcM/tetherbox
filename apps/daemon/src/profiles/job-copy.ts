import { join } from "node:path";
import {
  jobKindDirs,
  jobPath,
  RpcError,
  type CronJob,
  type EntryName,
  type ProfileId,
  type Webhook,
} from "@tetherbox/core";
import { isAlreadyExists, writeFileAtomically } from "../file-store.ts";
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

export async function copyJob({
  job,
  target,
}: {
  job: CatalogJob;
  target: LoadedProfile;
}): Promise<string> {
  if (job.profileId === target.id) {
    throw new RpcError(409, `"${job.name}" is already in this profile`);
  }

  await profileSubdir(target.dir, jobKindDirs[job.kind]);

  const path = jobPath(job);
  const content = job.kind === "cron" ? { ...job.job, sessionId: undefined } : job.job;

  try {
    await writeFileAtomically(join(target.dir, path), `${JSON.stringify(content, null, 2)}\n`, {
      ifExists: "fail",
    });
  } catch (error) {
    if (isAlreadyExists(error)) {
      throw new RpcError(409, `a ${job.kind} named "${job.name}" already exists; remove it first`);
    }

    throw error;
  }

  return path;
}
