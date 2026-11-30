import { useState } from "react";
import type { IntegrationCliStatusEntry } from "@tetherbox/core/app";
import { RotateCcwIcon, TerminalIcon } from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { CliOutputLog } from "./cli-output-log.tsx";
import {
  canRetryInstall,
  isCliInstalled,
  isCliInstalling,
  type CliInstallRunner,
} from "./use-cli-install-runner.ts";

export function CliInstallCard({
  entries,
  runner,
}: {
  entries: readonly IntegrationCliStatusEntry[];
  runner: CliInstallRunner;
}) {
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  if (entries.length === 0) {
    return null;
  }

  return (
    <div className="rounded-xl border border-border bg-card">
      <div className="px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">CLIs to install</span>
          <Badge variant="attribute">VM-wide · once</Badge>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Installed into user space (<code>~/.local/bin</code>) for the agent user when the profile
          is created.
        </p>
      </div>

      <div className="divide-y divide-border border-t border-border">
        {entries.map((entry) => {
          const job = runner.jobs[entry.integrationId];
          const isRunning = isCliInstalling(runner, entry.integrationId);
          const isInstalled = !isRunning && isCliInstalled(entry, job);
          const hasFailed = !isInstalled && job?.status === "failed";
          const showRetry = !isRunning && canRetryInstall(entry, job);
          const showLog = expandedLogs[entry.integrationId] === true || hasFailed;

          return (
            <div key={entry.integrationId} className="space-y-2 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-foreground">{entry.name}</span>
                    <code className="font-mono text-muted-foreground">{entry.binary}</code>
                  </div>
                  {entry.installDescription !== undefined && (
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {entry.installDescription}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {job !== undefined && job.output.trim() !== "" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        setExpandedLogs((prev) => ({
                          ...prev,
                          [entry.integrationId]: !prev[entry.integrationId],
                        }))
                      }
                    >
                      <TerminalIcon className="size-3" />
                      <span>{showLog ? "Hide log" : "Log"}</span>
                    </Button>
                  )}

                  {isInstalled ? (
                    <StatusBadge status="success">Installed</StatusBadge>
                  ) : isRunning ? (
                    <StatusBadge status="pending">Installing…</StatusBadge>
                  ) : showRetry ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => void runner.retry(entry.integrationId)}
                    >
                      <RotateCcwIcon data-icon="inline-start" />
                      <span>Retry</span>
                    </Button>
                  ) : entry.hasInstall ? (
                    <StatusBadge status="attention">Not installed</StatusBadge>
                  ) : (
                    <StatusBadge status="attention">Manual install</StatusBadge>
                  )}
                </div>
              </div>

              {hasFailed && <FieldError>{job.error}</FieldError>}

              {showLog && job !== undefined && <CliOutputLog output={job.output} variant="log" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
