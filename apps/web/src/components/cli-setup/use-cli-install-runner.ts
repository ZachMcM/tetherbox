import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { CliInstallJobState, IntegrationCliStatusEntry } from "@tetherbox/core/app";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { upsertCliInstallJob, useCliInstallJobs } from "../../lib/live/cli-store.ts";

export interface CliInstallRunner {
  readonly jobs: Readonly<Record<string, CliInstallJobState>>;
  readonly starting: Readonly<Record<string, boolean>>;
  readonly isAnyRunning: boolean;
  readonly installOne: (integrationId: string) => Promise<void>;
  readonly installAll: (integrationIds: readonly string[]) => Promise<void>;
}

export function isCliInstalled(
  entry: IntegrationCliStatusEntry,
  job: CliInstallJobState | undefined,
): boolean {
  if (entry.status.kind === "error") {
    return false;
  }

  return job === undefined ? entry.status.kind === "installed" : job.status === "completed";
}

export function isCliInstalling(runner: CliInstallRunner, integrationId: string): boolean {
  return (
    runner.starting[integrationId] === true || runner.jobs[integrationId]?.status === "running"
  );
}

export function useCliInstallRunner(): CliInstallRunner {
  const queryClient = useQueryClient();
  const jobs = useCliInstallJobs();
  const [starting, setStarting] = useState<Record<string, boolean>>({});
  const [startedJobIds, setStartedJobIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const settled = Object.values(jobs).filter(
      (job) => job.status !== "running" && startedJobIds.has(job.id),
    );

    if (settled.length === 0) {
      return;
    }

    for (const job of settled) {
      if (job.status === "completed") {
        toast.add({ type: "success", title: `Installed ${job.binary}` });
      } else {
        toast.add({
          type: "error",
          title: `Could not install ${job.binary}`,
          description: job.error,
        });
      }
    }

    setStartedJobIds(
      (prev) => new Set([...prev].filter((id) => !settled.some((job) => job.id === id))),
    );
  }, [jobs, startedJobIds]);

  const installOne = useCallback(
    async (integrationId: string) => {
      setStarting((prev) => ({ ...prev, [integrationId]: true }));

      try {
        const result = await unwrapJson(
          await appClient.clis[":integrationId"].install.$post({ param: { integrationId } }),
        );

        setStartedJobIds((prev) => new Set(prev).add(result.job.id));
        upsertCliInstallJob(result.job, queryClient);
      } catch (error) {
        toast.add({
          type: "error",
          title: `Could not start ${integrationId} install`,
          description: error instanceof Error ? error.message : String(error),
        });
      } finally {
        setStarting((prev) => ({ ...prev, [integrationId]: false }));
      }
    },
    [queryClient],
  );

  const installAll = useCallback(
    async (integrationIds: readonly string[]) => {
      await Promise.all(integrationIds.map((id) => installOne(id)));
    },
    [installOne],
  );

  const isAnyRunning =
    Object.values(jobs).some((job) => job.status === "running") ||
    Object.values(starting).some((isStarting) => isStarting);

  return { jobs, starting, isAnyRunning, installOne, installAll };
}
