import assert from "node:assert/strict";
import { test } from "node:test";
import type { LlmOAuth } from "./llm-oauth.ts";
import { LlmWebAuthManager } from "./llm-web-auth.ts";

function startWithStubLogin() {
  let tryCommit: (() => boolean) | undefined;
  const written = Promise.withResolvers<void>();
  const llmOAuth = {
    async login(options: Parameters<LlmOAuth["login"]>[0]) {
      tryCommit = options.tryCommit;
      options.interaction.notify({ type: "auth_url", url: "https://openrouter.ai/auth" });
      await new Promise<void>((resolve, reject) => {
        options.interaction.signal.addEventListener("abort", () => reject(new Error("cancelled")));
        written.promise.then(resolve, reject);
      });

      return { provider: options.provider, expires: Number.MAX_SAFE_INTEGER };
    },
  } as unknown as LlmOAuth;
  const manager = new LlmWebAuthManager({ llmOAuth, allowLoopback: false });

  return { manager, tryCommit: () => tryCommit?.() ?? false, finishWrite: written.resolve };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a login that has committed its credential cannot be cancelled", async () => {
  const { manager, tryCommit, finishWrite } = startWithStubLogin();
  const flow = await manager.start("openrouter", "https://box.ts.net");

  assert.equal(tryCommit(), true);
  assert.deepEqual(manager.cancel(flow.id), { cancelled: false });

  finishWrite();
  await settle();

  assert.equal(manager.get(flow.id).status, "completed");
  manager.stopAll();
});

test("a cancelled login refuses to commit its credential", async () => {
  const { manager, tryCommit } = startWithStubLogin();
  const flow = await manager.start("openrouter", "https://box.ts.net");

  assert.deepEqual(manager.cancel(flow.id), { cancelled: true });
  assert.equal(tryCommit(), false);

  await settle();

  assert.equal(manager.get(flow.id).status, "cancelled");
});
