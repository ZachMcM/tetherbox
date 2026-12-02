import { chmod, mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { createAdaptorServer } from "@hono/node-server";
import { createInternalApi } from "@tetherbox/core";
import { createInternalHandlers, type InternalHandlerDeps } from "./handlers/index.ts";

export interface InternalServerDeps extends InternalHandlerDeps {
  socketPath: string;
}

export async function startInternalServer({ socketPath, ...deps }: InternalServerDeps) {
  const app = createInternalApi(createInternalHandlers(deps));
  const server = createAdaptorServer({ fetch: app.fetch });

  await mkdir(dirname(socketPath), { recursive: true });
  await rm(socketPath, { force: true });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, resolve);
  });
  await chmod(socketPath, 0o660);

  return server;
}
