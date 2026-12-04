import { Hono } from "hono";
import type { BotValidation } from "../../../bot.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";

export interface BotValidationHandlers {
  validate(run: RunContext): Promise<BotValidation>;
}

export function createBotValidationRoutes(handlers: BotValidationHandlers) {
  return new Hono<InternalEnv>().post("/rpc/bot/validate", async (c) =>
    c.json(await handlers.validate(c.get("run"))),
  );
}
