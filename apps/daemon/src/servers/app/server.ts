import { existsSync } from "node:fs";
import { serveStatic } from "@hono/node-server/serve-static";
import { createNodeWebSocket } from "@hono/node-ws";
import { createAppApi } from "@tetherbox/core";
import { Hono } from "hono";
import { createSessionArtifactHandler } from "./artifacts.ts";
import { createAuthRoutes, requireAppToken } from "./auth.ts";
import { createAttachmentRoutes } from "./attachments.ts";
import { createBrowserStreamHandler, requireSameHost } from "./browser-stream.ts";
import { createEventStreamHandler } from "./event-stream.ts";
import { createAppHandlers, type AppHandlerDeps } from "./handlers/index.ts";
import { createOAuthCallbackHandler } from "./oauth-callback.ts";

export interface AppServerDeps extends AppHandlerDeps {
  appToken: string;
  shutdownSignal?: AbortSignal;
}

/**
 * Private Hono app server for the web UI, SSE stream, and typed RPC endpoints. Exposed only on the
 * tailnet via Tailscale Serve and gated by the daemon's `app-token` so local unprivileged processes
 * (including `tetherbox-agent`) cannot hit admin routes over loopback. Call `injectWebSocket` with
 * the HTTP server that serves `app` so the browser sign-in stream can upgrade.
 */
export function createAppServer(deps: AppServerDeps) {
  const { config, appToken, db, events, oauth, turns, browserSignIns, shutdownSignal } = deps;
  const api = createAppApi(createAppHandlers(deps));
  const app = new Hono();
  const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app });

  app.route("/api/auth", createAuthRoutes(appToken));
  app.get("/api/oauth/callback", createOAuthCallbackHandler(oauth, deps.registry));
  app.use("/api/*", requireAppToken(appToken));
  app.get(
    "/api/events",
    createEventStreamHandler({
      events,
      liveRunEvents: () => turns.liveRunEvents(),
      shutdownSignal,
    }),
  );
  app.route("/api", createAttachmentRoutes({ config, sessions: db.sessions }));
  app.get(
    "/api/sessions/:sessionId/artifact",
    createSessionArtifactHandler({ sessions: deps.db.sessions, registry: deps.registry }),
  );
  app.get(
    "/api/browser/sign-ins/:signInId/stream",
    requireSameHost,
    createBrowserStreamHandler({ browserSignIns, upgradeWebSocket }),
  );
  app.route("/api", api);
  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  if (config.webDir !== undefined && existsSync(config.webDir)) {
    const root = config.webDir;

    app.use("/*", serveStatic({ root }));
    app.get("*", serveStatic({ root, path: "index.html" }));
  }

  return { app, injectWebSocket };
}
