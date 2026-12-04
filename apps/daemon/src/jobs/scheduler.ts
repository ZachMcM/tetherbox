import { join } from "node:path";
import {
  botLayout,
  type CronJob,
  type EntryName,
  type BotId,
  type BotIssue,
} from "@tetherbox/core";
import { Cron } from "croner";
import type { LoadedBot } from "../bots/registry.ts";

export type CronFire = (bot: LoadedBot, name: EntryName, job: CronJob) => void;

export class Scheduler {
  readonly #jobs = new Map<BotId, Cron[]>();
  readonly #onFire: CronFire;
  readonly #userTimezone: () => string;

  constructor(onFire: CronFire, userTimezone: () => string) {
    this.#onFire = onFire;
    this.#userTimezone = userTimezone;
  }

  sync(bot: LoadedBot): BotIssue[] {
    this.remove(bot.id);

    const issues: BotIssue[] = [];
    const crons: Cron[] = [];
    const userTimezone = this.#userTimezone();

    for (const [name, job] of bot.cron) {
      try {
        crons.push(
          new Cron(job.schedule, { timezone: job.timezone ?? userTimezone, protect: true }, () =>
            this.#onFire(bot, name, job),
          ),
        );
      } catch (error) {
        issues.push({
          file: join(bot.dir, botLayout.cronDir, `${name}.json`),
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    this.#jobs.set(bot.id, crons);

    return issues;
  }

  syncAll(bots: readonly LoadedBot[]): BotIssue[] {
    const active = new Set(bots.map((bot) => bot.id));

    for (const botId of this.#jobs.keys()) {
      if (!active.has(botId)) {
        this.remove(botId);
      }
    }

    const issues: BotIssue[] = [];

    for (const bot of bots) {
      issues.push(...this.sync(bot));
    }

    return issues;
  }

  remove(botId: BotId): void {
    for (const cron of this.#jobs.get(botId) ?? []) {
      cron.stop();
    }

    this.#jobs.delete(botId);
  }

  stopAll(): void {
    for (const botId of this.#jobs.keys()) {
      this.remove(botId);
    }
  }
}
