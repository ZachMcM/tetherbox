import type { NodeWebSocket } from "@hono/node-ws";
import {
  BROWSER_STREAM_CLOSE,
  browserSignInIdSchema,
  requestHost,
  RpcError,
} from "@tetherbox/core";
import type { MiddlewareHandler } from "hono";
import type { BrowserSignIns, ViewerConnection } from "../../browser/sign-ins.ts";

/**
 * The same-origin policy does not cover WebSockets, and the session cookie is not bound to a
 * port, so without this check a page served from another port of this host could open the
 * stream with the user's cookie.
 */
export const requireSameHost: MiddlewareHandler = async (c, next) => {
  const origin = c.req.header("origin");

  if (origin === undefined) {
    return next();
  }

  let host: string;

  try {
    host = requestHost(c.req.url, c.req.raw.headers);
  } catch (error) {
    if (error instanceof RpcError) {
      return c.json({ error: error.message }, error.status);
    }

    throw error;
  }

  if (URL.parse(origin)?.host !== host) {
    return c.json({ error: "cross-origin request" }, 403);
  }

  await next();
};

/** Relays a sign-in's live browser view to the web app and the user's input back. */
export function createBrowserStreamHandler({
  browserSignIns,
  upgradeWebSocket,
}: {
  browserSignIns: BrowserSignIns;
  upgradeWebSocket: NodeWebSocket["upgradeWebSocket"];
}) {
  return upgradeWebSocket((c) => {
    const signInId = browserSignInIdSchema.safeParse(c.req.param("signInId"));
    let connection: ViewerConnection | undefined;

    return {
      onOpen(_event, ws) {
        connection = signInId.success
          ? browserSignIns.attach(signInId.data, {
              send: (message) => ws.send(JSON.stringify(message)),
              close: (code, reason) => ws.close(code, reason),
            })
          : undefined;

        if (connection === undefined) {
          ws.close(BROWSER_STREAM_CLOSE.failed, "no such sign-in");
        }
      },
      onMessage(event) {
        if (typeof event.data === "string") {
          connection?.receive(event.data);
        }
      },
      onClose() {
        connection?.detach();
      },
    };
  });
}
