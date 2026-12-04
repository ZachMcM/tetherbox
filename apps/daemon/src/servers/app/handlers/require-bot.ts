import { RpcError, type BotId } from "@tetherbox/core";
import type { LoadedBot, BotRegistry } from "../../../bots/registry.ts";

export function requireBot(registry: BotRegistry, id: BotId): LoadedBot {
  const bot = registry.get(id);

  if (bot === undefined) {
    throw new RpcError(404, `bot "${id}" not found`);
  }

  return bot;
}
