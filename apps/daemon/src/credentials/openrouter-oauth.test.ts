import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { AuthEvent, OAuthCredential, ProviderAuthInteraction } from "@earendil-works/pi-ai";
import { createOpenRouterLogin, OPENROUTER_CALLBACK_PATH } from "./openrouter-oauth.ts";

const ORIGIN = "https://tetherbox.example.ts.net";

function startLogin({
  controller = new AbortController(),
  save = async () => {},
}: {
  controller?: AbortController;
  save?: (credential: OAuthCredential) => Promise<void>;
} = {}) {
  const openRouter = createOpenRouterLogin();
  const events: AuthEvent[] = [];
  const interaction: ProviderAuthInteraction = {
    signal: controller.signal,
    notify: (event) => events.push(event),
    prompt: () => Promise.reject(new Error("unexpected prompt")),
  };
  const credential = openRouter.login({ interaction, origin: ORIGIN, save });
  const authEvent = events.find((event) => event.type === "auth_url");

  assert.ok(authEvent?.type === "auth_url");

  const authUrl = new URL(authEvent.url);
  const callbackUrl = new URL(authUrl.searchParams.get("callback_url") ?? "");
  const callbackId = callbackUrl.pathname.slice(OPENROUTER_CALLBACK_PATH.length + 1);

  return { openRouter, credential, authUrl, callbackUrl, callbackId };
}

test("OpenRouter callback points at the web UI origin and saves the exchanged key", async (t) => {
  const saved: OAuthCredential[] = [];
  const { openRouter, credential, authUrl, callbackUrl, callbackId } = startLogin({
    save: async (value) => {
      saved.push(value);
    },
  });
  let exchangeBody: Record<string, string> | undefined;

  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    exchangeBody = JSON.parse(String(init.body));

    return Response.json({ key: "sk-or-v1-real" });
  });

  assert.equal(callbackUrl.origin, ORIGIN);
  assert.ok(callbackUrl.pathname.startsWith(`${OPENROUTER_CALLBACK_PATH}/`));
  assert.notEqual(callbackId, "");

  await openRouter.complete(callbackId, "auth-code");

  assert.deepEqual(
    saved.map((value) => value.access),
    ["sk-or-v1-real"],
  );
  assert.equal((await credential).access, "sk-or-v1-real");
  assert.equal(exchangeBody?.code, "auth-code");
  assert.equal(
    createHash("sha256")
      .update(exchangeBody?.code_verifier ?? "")
      .digest("base64url"),
    authUrl.searchParams.get("code_challenge"),
  );
});

test("OpenRouter callback rejects unknown ids and missing codes", async () => {
  const { openRouter, credential, callbackId } = startLogin();

  await assert.rejects(openRouter.complete("not-a-login", "code"), /Unknown or expired/);
  await assert.rejects(openRouter.complete(callbackId, undefined), /did not include a code/);
  await assert.rejects(credential, /did not include a code/);
  await assert.rejects(openRouter.complete(callbackId, "code"), /Unknown or expired/);
});

test("cancelling an OpenRouter login drops its callback", async () => {
  const controller = new AbortController();
  const { openRouter, credential, callbackId } = startLogin({ controller });

  controller.abort();

  await assert.rejects(credential, /Login cancelled/);
  await assert.rejects(openRouter.complete(callbackId, "code"), /Unknown or expired/);
});

test("OpenRouter callback fails when the key cannot be saved", async (t) => {
  const { openRouter, credential, callbackId } = startLogin({
    save: async () => {
      throw new Error("disk full");
    },
  });

  t.mock.method(globalThis, "fetch", async () => Response.json({ key: "sk-or-v1-real" }));

  await assert.rejects(openRouter.complete(callbackId, "auth-code"), /disk full/);
  await assert.rejects(credential, /disk full/);
});
