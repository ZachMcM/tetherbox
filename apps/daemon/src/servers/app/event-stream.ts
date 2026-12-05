import { botIdSchema, sessionIdSchema, type BotId } from "@tetherbox/core";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { DaemonEvent, DaemonEventBus } from "../../events.ts";

const SSE_HEARTBEAT_MS = 25_000;

function matchesEventFilter(
  event: DaemonEvent,
  botId: BotId | undefined,
  sessionId: string | undefined,
): boolean {
  if (event.kind === "cli_install_updated" || event.kind === "cli_auth_updated") {
    return botId === undefined && sessionId === undefined;
  }

  if (event.kind === "session_updated") {
    if (botId !== undefined && event.session.botId !== botId) {
      return false;
    }

    if (sessionId !== undefined && event.session.id !== sessionId) {
      return false;
    }

    return true;
  }

  if (event.kind === "mcp_elicitation_requested") {
    if (botId !== undefined && event.elicitation.botId !== botId) {
      return false;
    }

    if (sessionId !== undefined && event.elicitation.sessionId !== sessionId) {
      return false;
    }

    return true;
  }

  if (botId !== undefined && event.botId !== botId) {
    return false;
  }

  if (sessionId !== undefined && event.sessionId !== sessionId) {
    return false;
  }

  return true;
}

export function createEventStreamHandler({
  events,
  liveRunEvents,
  shutdownSignal,
}: {
  events: DaemonEventBus;
  liveRunEvents: () => readonly DaemonEvent[];
  shutdownSignal?: AbortSignal | undefined;
}) {
  return (c: Context) => {
    const rawBotId = c.req.query("botId");
    const rawSessionId = c.req.query("sessionId");
    const botId = rawBotId !== undefined ? botIdSchema.safeParse(rawBotId) : null;
    const sessionId = rawSessionId !== undefined ? sessionIdSchema.safeParse(rawSessionId) : null;

    if (botId !== null && !botId.success) {
      return c.json({ error: "invalid botId" }, 400);
    }

    if (sessionId !== null && !sessionId.success) {
      return c.json({ error: "invalid sessionId" }, 400);
    }

    const filterBotId = botId?.data;
    const filterSessionId = sessionId?.data;

    return streamSSE(c, async (stream) => {
      if (shutdownSignal?.aborted) {
        return;
      }

      let closedFlag = false;
      const { promise: closed, resolve: resolveClosed } = Promise.withResolvers<void>();

      const send = (event: DaemonEvent): void => {
        if (!closedFlag && matchesEventFilter(event, filterBotId, filterSessionId)) {
          void stream.writeSSE({ event: event.kind, data: JSON.stringify(event) });
        }
      };
      const unsubscribe = events.subscribe(send);

      const heartbeat = setInterval(() => {
        if (!closedFlag) {
          void stream.write(": keepalive\n\n");
        }
      }, SSE_HEARTBEAT_MS);

      heartbeat.unref();

      const close = () => {
        if (closedFlag) {
          return;
        }

        closedFlag = true;
        clearInterval(heartbeat);
        unsubscribe();
        shutdownSignal?.removeEventListener("abort", close);
        resolveClosed();
      };

      stream.onAbort(close);
      shutdownSignal?.addEventListener("abort", close, { once: true });

      void stream.writeSSE({ event: "connected", data: JSON.stringify({ ok: true }) });

      for (const event of liveRunEvents()) {
        send(event);
      }

      await closed;
    });
  };
}
