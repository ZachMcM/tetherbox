import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { addStarterInputSchema, type AddStarterInput } from "../../../integration.ts";
import type { InternalEnv, RunContext } from "../run-context.ts";
import type { AddStarterResult } from "../schemas.ts";

export interface RunStarterHandlers {
  add(run: RunContext, input: AddStarterInput): Promise<AddStarterResult>;
}

export function createRunStarterRoutes(handlers: RunStarterHandlers) {
  return new Hono<InternalEnv>().post(
    "/rpc/starters/add",
    zValidator("json", addStarterInputSchema),
    async (c) => c.json(await handlers.add(c.get("run"), c.req.valid("json"))),
  );
}
