import type { AppSettings, SettingsHandlers, TelemetryDisabledReason } from "@tetherbox/core";
import type { DaemonConfig } from "../../../config.ts";
import type { AppSettingsTable, StoredAppSettings } from "../../../db/settings.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { BotRegistry } from "../../../bots/registry.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";

export function createSettingsHandlers({
  config,
  settings,
  scheduler,
  registry,
  turns,
}: {
  config: DaemonConfig;
  settings: AppSettingsTable;
  scheduler: Scheduler;
  registry: BotRegistry;
  turns: TurnRunner;
}): SettingsHandlers {
  const telemetryDisabledReason: TelemetryDisabledReason | null =
    config.telemetry.kind === "disabled" ? config.telemetry.reason : null;
  const withTelemetryStatus = (stored: StoredAppSettings): AppSettings => ({
    ...stored,
    telemetryDisabledReason,
  });

  return {
    get: () => withTelemetryStatus(settings.get()),
    update: (input) => {
      const previousTimezone = settings.userTimezone();
      const updated = settings.update(input);

      if (settings.userTimezone() !== previousTimezone) {
        scheduler.syncAll(registry.all());
      }

      if (input.maxConcurrentTurns !== undefined) {
        turns.drainQueue();
      }

      return withTelemetryStatus(updated);
    },
  };
}
