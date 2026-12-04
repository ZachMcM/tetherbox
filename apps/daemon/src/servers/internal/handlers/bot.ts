import type { BotValidationHandlers } from "@tetherbox/core";
import type { IntegrationRegistry } from "../../../bots/integrations.ts";
import { loadBot, type BotRegistry } from "../../../bots/registry.ts";

export function createBotValidationHandlers({
  integrations,
  registry,
}: {
  integrations: IntegrationRegistry;
  registry: BotRegistry;
}): BotValidationHandlers {
  return {
    async validate(run) {
      const bot = registry.get(run.botId);

      if (bot === undefined) {
        return { ok: false, issues: [{ file: run.botId, message: "bot is not loaded" }] };
      }

      const load = await loadBot(bot.id, bot.dir);

      const issues = [...load.issues, ...(await integrations.read()).issues];

      return issues.length === 0 ? { ok: true } : { ok: false, issues };
    },
  };
}
