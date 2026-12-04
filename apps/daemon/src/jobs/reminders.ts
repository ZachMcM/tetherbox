import type {
  EntryName,
  BotId,
  ScheduledReminder,
  ScheduleReminderInput,
  SessionId,
} from "@tetherbox/core";
import type { ReminderTable } from "../db/reminders.ts";

const MAX_TIMEOUT_MS = 2_147_483_647;

export type ReminderFire = (botId: BotId, reminder: ScheduledReminder) => void;

function timerKey(botId: BotId, name: EntryName): string {
  return `${botId}:${name}`;
}

function computeFireAt(input: ScheduleReminderInput, now: number): string {
  switch (input.kind) {
    case "at":
      return new Date(Date.parse(input.fireAt)).toISOString();
    case "in":
      return new Date(now + input.delaySeconds * 1000).toISOString();
    default: {
      const exhaustive: never = input;

      return exhaustive;
    }
  }
}

/**
 * Persists one-shot reminders in SQLite so they survive daemon restarts without creating
 * git-tracked cron files.
 */
export class ReminderStore {
  readonly #table: ReminderTable;
  readonly #reminders = new Map<BotId, Map<EntryName, ScheduledReminder>>();
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #onFire: ReminderFire;

  constructor(table: ReminderTable, onFire: ReminderFire) {
    this.#table = table;
    this.#onFire = onFire;
  }

  loadAll(): void {
    this.stopAll();
    this.#reminders.clear();

    for (const { botId, reminder } of this.#table.listAll()) {
      this.#remindersFor(botId).set(reminder.name, reminder);
      this.#arm(botId, reminder);
    }
  }

  schedule(botId: BotId, input: ScheduleReminderInput, sessionId: SessionId): ScheduledReminder {
    const now = Date.now();
    const fireAt = computeFireAt(input, now);
    const reminder: ScheduledReminder = {
      name: input.name,
      fireAt,
      prompt: input.prompt,
      createdAt: new Date(now).toISOString(),
      sessionId,
    };

    this.#table.upsert(botId, reminder);
    this.#remindersFor(botId).set(reminder.name, reminder);
    this.#arm(botId, reminder);

    return reminder;
  }

  list(botId: BotId): ScheduledReminder[] {
    return [...(this.#reminders.get(botId)?.values() ?? [])].toSorted((a, b) =>
      a.fireAt.localeCompare(b.fireAt),
    );
  }

  cancel(botId: BotId, name: EntryName): boolean {
    this.#clearTimer(botId, name);

    const existed = this.#reminders.get(botId)?.delete(name) ?? false;

    this.#table.delete(botId, name);

    return existed;
  }

  cancelBySession(sessionId: SessionId): void {
    for (const [botId, reminders] of this.#reminders) {
      for (const [name, reminder] of reminders) {
        if (reminder.sessionId === sessionId) {
          this.cancel(botId, name);
        }
      }
    }
  }

  cancelByBot(botId: BotId): void {
    for (const name of this.#reminders.get(botId)?.keys() ?? []) {
      this.cancel(botId, name);
    }

    this.#reminders.delete(botId);
  }

  stopAll(): void {
    for (const timer of this.#timers.values()) {
      clearTimeout(timer);
    }

    this.#timers.clear();
  }

  #arm(botId: BotId, reminder: ScheduledReminder): void {
    this.#clearTimer(botId, reminder.name);

    const remainingMs = Date.parse(reminder.fireAt) - Date.now();

    if (remainingMs > MAX_TIMEOUT_MS) {
      const timer = setTimeout(() => this.#arm(botId, reminder), MAX_TIMEOUT_MS);

      this.#timers.set(timerKey(botId, reminder.name), timer);

      return;
    }

    const delayMs = Math.max(0, remainingMs);
    const timer = setTimeout(() => {
      this.#fire(botId, reminder.name);
    }, delayMs);

    this.#timers.set(timerKey(botId, reminder.name), timer);
  }

  #fire(botId: BotId, name: EntryName): void {
    const reminder = this.#reminders.get(botId)?.get(name);

    if (reminder === undefined) {
      return;
    }

    this.cancel(botId, name);

    try {
      this.#onFire(botId, reminder);
    } catch (error) {
      console.error(`failed to start follow-up turn for reminder ${reminder.name}`, error);
    }
  }

  #clearTimer(botId: BotId, name: EntryName): void {
    const key = timerKey(botId, name);
    const existing = this.#timers.get(key);

    if (existing !== undefined) {
      clearTimeout(existing);
      this.#timers.delete(key);
    }
  }

  #remindersFor(botId: BotId): Map<EntryName, ScheduledReminder> {
    let reminders = this.#reminders.get(botId);

    if (reminders === undefined) {
      reminders = new Map();
      this.#reminders.set(botId, reminders);
    }

    return reminders;
  }
}
