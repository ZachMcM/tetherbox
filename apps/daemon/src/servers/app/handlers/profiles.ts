import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  defaultBuddy,
  integrationKey,
  RpcError,
  type ProfileDetail,
  type ProfileHandlers,
  type ProfileId,
  type ProfileSummary,
} from "@tetherbox/core";
import type { DaemonConfig } from "../../../config.ts";
import type { ProfileTable } from "../../../db/profiles.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { DaemonEventBus } from "../../../events.ts";
import type { Poller } from "../../../jobs/poller.ts";
import { createProfileOnDisk, deleteProfileOnDisk } from "../../../profiles/files.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import {
  loadProfile,
  type LoadedProfile,
  type ProfileRegistry,
} from "../../../profiles/registry.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { requireProfile } from "./require-profile.ts";

export function createProfileHandlers({
  integrations,
  config,
  sessions,
  records,
  events,
  registry,
  scheduler,
  poller,
  reminders,
  turns,
}: {
  integrations: IntegrationRegistry;
  config: DaemonConfig;
  sessions: SessionTable;
  records: ProfileTable;
  events: DaemonEventBus;
  registry: ProfileRegistry;
  scheduler: Scheduler;
  poller: Poller;
  reminders: ReminderStore;
  turns: TurnRunner;
}): ProfileHandlers {
  const toSummary = (profile: LoadedProfile): ProfileSummary => ({
    ...records.get(profile.id),
    id: profile.id,
    integrationCount: integrations.enabledRefs(profile.id).length,
    cronCount: profile.cron.size,
    webhookCount: profile.webhooks.size,
    pollJobCount: poller.list(profile.id).length,
    reminderCount: reminders.list(profile.id).length,
  });

  const toDetail = async (profile: LoadedProfile): Promise<ProfileDetail> => {
    const load = await loadProfile(profile.id, profile.dir);

    return {
      ...records.get(profile.id),
      id: profile.id,
      cron: [...profile.cron.entries()].map(([name, job]) => ({ name, job })),
      webhooks: [...profile.webhooks.entries()].map(([name, webhook]) => ({ name, webhook })),
      pollJobs: poller.list(profile.id),
      reminders: reminders.list(profile.id),
      issues: load.issues,
      enabledIntegrations: integrations.enabledRefs(profile.id).map(integrationKey),
    };
  };

  const reloadOrThrow = async (id: ProfileId): Promise<LoadedProfile> => {
    const load = await registry.reload(id);

    if (load.kind === "invalid") {
      throw new RpcError(400, load.issues.map((issue) => issue.message).join("; "));
    }

    scheduler.sync(load.profile);

    return load.profile;
  };

  return {
    async list() {
      await integrations.reload();

      return registry.all().map(toSummary);
    },
    async get(id) {
      await integrations.reload();

      return toDetail(requireProfile(registry, id));
    },
    async create(input) {
      await createProfileOnDisk({ profilesDir: config.profilesDir, input });
      records.upsert(input.id, {
        name: input.name,
        description: input.description ?? "",
        model: input.model ?? null,
        buddy: input.buddy ?? defaultBuddy(input.id),
      });

      const profile = await reloadOrThrow(input.id);

      await integrations.reload();
      const welcomeSessionId = turns.startWelcome(input.id);

      return { profile: await toDetail(profile), welcomeSessionId };
    },
    async update(id, { name, description, model, buddy }) {
      const profile = requireProfile(registry, id);

      if (
        name !== undefined ||
        description !== undefined ||
        model !== undefined ||
        buddy !== undefined
      ) {
        records.upsert(id, {
          ...(name !== undefined && { name }),
          ...(description !== undefined && { description }),
          ...(model !== undefined && { model }),
          ...(buddy !== undefined && { buddy }),
        });
      }

      return toDetail(profile);
    },
    async delete(id) {
      requireProfile(registry, id);
      scheduler.remove(id);

      const existingIds = sessions.list(id).map((session) => session.id);

      try {
        await turns.cancelProfile(id, existingIds);
        poller.cancelByProfile(id);
        reminders.cancelByProfile(id);

        const deletedIds = sessions.deleteByProfile(id);

        await rm(join(config.sessionsDir, id), { recursive: true, force: true });
        await deleteProfileOnDisk(config.profilesDir, id);
        await registry.remove(id);
        records.delete(id);

        for (const sessionId of deletedIds) {
          events.emit({ kind: "session_deleted", profileId: id, sessionId });
        }
      } finally {
        turns.finishProfileDeletion(id);
      }
    },
    cancelPollJob(id, name) {
      requireProfile(registry, id);

      return { cancelled: poller.cancel(id, name) };
    },
    cancelReminder(id, name) {
      requireProfile(registry, id);

      return { cancelled: reminders.cancel(id, name) };
    },
  };
}
