import { access } from "node:fs/promises";
import { join } from "node:path";
import type { BotTable } from "../db/bots.ts";
import { isMissing } from "../file-store.ts";
import type { BotRegistry } from "./registry.ts";

async function dirExists(path: string): Promise<boolean> {
  try {
    await access(path);

    return true;
  } catch (error) {
    if (isMissing(error)) {
      return false;
    }

    throw error;
  }
}

export async function reconcileBotRecords({
  botsDir,
  registry,
  table,
}: {
  botsDir: string;
  registry: BotRegistry;
  table: BotTable;
}): Promise<void> {
  for (const bot of registry.all()) {
    if (table.find(bot.id) === undefined) {
      table.upsert(bot.id, {});
    }
  }

  for (const id of table.ids()) {
    if (!(await dirExists(join(botsDir, id)))) {
      table.delete(id);
    }
  }
}
