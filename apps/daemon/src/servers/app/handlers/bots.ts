import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  defaultBuddy,
  integrationKey,
  RpcError,
  type BotDetail,
  type BotHandlers,
  type BotId,
  type BotSummary,
} from "@tetherbox/core";
import type { AgentProcessRunner } from "../../../clis/agent-process.ts";
import type { DaemonConfig } from "../../../config.ts";
import type { BotTable } from "../../../db/bots.ts";
import type { SessionTable } from "../../../db/sessions.ts";
import type { DaemonEventBus } from "../../../events.ts";
import type { Poller } from "../../../jobs/poller.ts";
import { createBotOnDisk, deleteBotOnDisk } from "../../../bots/files.ts";
import type { IntegrationRegistry } from "../../../bots/integrations.ts";
import { loadBot, type LoadedBot, type BotRegistry } from "../../../bots/registry.ts";
import type { ReminderStore } from "../../../jobs/reminders.ts";
import type { Scheduler } from "../../../jobs/scheduler.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";
import { requireBot } from "./require-bot.ts";

export function createBotHandlers({
  integrations,
  config,
  runner,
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
  runner: AgentProcessRunner;
  sessions: SessionTable;
  records: BotTable;
  events: DaemonEventBus;
  registry: BotRegistry;
  scheduler: Scheduler;
  poller: Poller;
  reminders: ReminderStore;
  turns: TurnRunner;
}): BotHandlers {
  const toSummary = (bot: LoadedBot): BotSummary => ({
    ...records.get(bot.id),
    id: bot.id,
    integrationCount: integrations.enabledRefs(bot.id).length,
    cronCount: bot.cron.size,
    webhookCount: bot.webhooks.size,
    pollJobCount: poller.list(bot.id).length,
    reminderCount: reminders.list(bot.id).length,
  });

  const toDetail = async (bot: LoadedBot): Promise<BotDetail> => {
    const load = await loadBot(bot.id, bot.dir);

    return {
      ...records.get(bot.id),
      id: bot.id,
      cron: [...bot.cron.entries()].map(([name, job]) => ({ name, job })),
      webhooks: [...bot.webhooks.entries()].map(([name, webhook]) => ({ name, webhook })),
      pollJobs: poller.list(bot.id),
      reminders: reminders.list(bot.id),
      issues: load.issues,
      enabledIntegrations: integrations.enabledRefs(bot.id).map(integrationKey),
    };
  };

  const reloadOrThrow = async (id: BotId): Promise<LoadedBot> => {
    const load = await registry.reload(id);

    if (load.kind === "invalid") {
      throw new RpcError(400, load.issues.map((issue) => issue.message).join("; "));
    }

    scheduler.sync(load.bot);

    return load.bot;
  };

  return {
    async list() {
      await integrations.reload();

      return registry.all().map(toSummary);
    },
    async get(id) {
      await integrations.reload();

      return toDetail(requireBot(registry, id));
    },
    async create(input) {
      await createBotOnDisk({ botsDir: config.botsDir, input, runner });
      records.upsert(input.id, {
        name: input.name,
        description: input.description ?? "",
        model: input.model ?? null,
        buddy: input.buddy ?? defaultBuddy(input.id),
      });

      const bot = await reloadOrThrow(input.id);

      await integrations.reload();

      return toDetail(bot);
    },
    async update(id, { name, description, model, buddy }) {
      const bot = requireBot(registry, id);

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

      return toDetail(bot);
    },
    async delete(id) {
      requireBot(registry, id);
      scheduler.remove(id);

      const existingIds = sessions.list(id).map((session) => session.id);

      try {
        await turns.cancelBot(id, existingIds);
        poller.cancelByBot(id);
        reminders.cancelByBot(id);

        const deletedIds = sessions.deleteByBot(id);

        await rm(join(config.sessionsDir, id), { recursive: true, force: true });
        await deleteBotOnDisk(config.botsDir, id);
        await registry.remove(id);
        records.delete(id);

        for (const sessionId of deletedIds) {
          events.emit({ kind: "session_deleted", botId: id, sessionId });
        }
      } finally {
        turns.finishBotDeletion(id);
      }
    },
    cancelPollJob(id, name) {
      requireBot(registry, id);

      return { cancelled: poller.cancel(id, name) };
    },
    cancelReminder(id, name) {
      requireBot(registry, id);

      return { cancelled: reminders.cancel(id, name) };
    },
  };
}
