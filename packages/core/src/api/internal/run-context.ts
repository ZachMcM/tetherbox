import type { BotId, RunId, SessionId } from "../../ids.ts";

export interface RunContext {
  runId: RunId;
  botId: BotId;
  sessionId: SessionId;
}

export interface InternalEnv {
  Variables: { run: RunContext };
}
