import type { SettingsHandlers } from "@tetherbox/core";
import type { AppSettingsTable } from "../../../db/settings.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";

export function createSettingsHandlers({
  settings,
  scheduler,
  registry,
}: {
  settings: AppSettingsTable;
  scheduler: Scheduler;
  registry: ProfileRegistry;
}): SettingsHandlers {
  return {
    get: () => settings.get(),
    update: (input) => {
      const previousTimezone = settings.userTimezone();
      const updated = settings.update(input);

      if (settings.userTimezone() !== previousTimezone) {
        scheduler.syncAll(registry.all());
      }

      return updated;
    },
  };
}
