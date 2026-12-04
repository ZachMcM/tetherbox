import { randomBytes } from "node:crypto";
import type { OAuthCredential, ProviderAuthInteraction } from "@earendil-works/pi-ai";
import { z } from "zod";
import { createPkce } from "./oauth-flow.ts";

const AUTHORIZE_URL = "https://openrouter.ai/auth";
const KEY_EXCHANGE_URL = "https://openrouter.ai/api/v1/auth/keys";
const KEY_EXCHANGE_TIMEOUT_MS = 30_000;

export const OPENROUTER_CALLBACK_PATH = "/api/llm/oauth/openrouter/callback";

const keyResponseSchema = z.object({ key: z.string().min(1) });

interface PendingLogin {
  readonly verifier: string;
  readonly signal: AbortSignal;
  readonly save: SaveCredential;
  resolve(credential: OAuthCredential): void;
  reject(error: Error): void;
}

type SaveCredential = (credential: OAuthCredential) => Promise<void>;

export interface OpenRouterLogin {
  login(options: {
    interaction: ProviderAuthInteraction;
    origin: string;
    save: SaveCredential;
  }): Promise<OAuthCredential>;
  complete(callbackId: string, code: string | undefined): Promise<void>;
}

async function exchangeCode(
  code: string,
  verifier: string,
  signal: AbortSignal,
): Promise<OAuthCredential> {
  const response = await fetch(KEY_EXCHANGE_URL, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(KEY_EXCHANGE_TIMEOUT_MS)]),
  });
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`OpenRouter key exchange returned ${response.status}: ${text.slice(0, 500)}`);
  }

  const { key } = keyResponseSchema.parse(JSON.parse(text));

  return { type: "oauth", access: key, refresh: "", expires: Number.MAX_SAFE_INTEGER };
}

/**
 * OpenRouter's PKCE sign-in with the callback served by the app server, so it works from any
 * browser that can reach the web UI. OpenRouter sends no `state`, so each login gets an
 * unguessable callback id in its path.
 */
export function createOpenRouterLogin(): OpenRouterLogin {
  const pending = new Map<string, PendingLogin>();

  return {
    login({ interaction, origin, save }) {
      const { signal } = interaction;

      if (signal.aborted) {
        return Promise.reject(new Error("Login cancelled"));
      }

      const callbackId = randomBytes(24).toString("base64url");
      const { verifier, challenge } = createPkce();
      const authorizeUrl = new URL(AUTHORIZE_URL);

      authorizeUrl.search = new URLSearchParams({
        callback_url: `${origin}${OPENROUTER_CALLBACK_PATH}/${callbackId}`,
        code_challenge: challenge,
        code_challenge_method: "S256",
      }).toString();

      return new Promise<OAuthCredential>((resolve, reject) => {
        const onAbort = () => {
          pending.delete(callbackId);
          reject(new Error("Login cancelled"));
        };

        signal.addEventListener("abort", onAbort, { once: true });
        pending.set(callbackId, {
          verifier,
          signal,
          save,
          resolve: (credential) => {
            signal.removeEventListener("abort", onAbort);
            resolve(credential);
          },
          reject: (error) => {
            signal.removeEventListener("abort", onAbort);
            reject(error);
          },
        });
        interaction.notify({
          type: "auth_url",
          url: authorizeUrl.toString(),
          instructions: "Complete sign-in in your browser.",
        });
      });
    },
    async complete(callbackId, code) {
      const login = pending.get(callbackId);

      if (login === undefined) {
        throw new Error("Unknown or expired OpenRouter sign-in");
      }

      pending.delete(callbackId);

      try {
        if (code === undefined || code === "") {
          throw new Error("OpenRouter callback did not include a code");
        }

        const credential = await exchangeCode(code, login.verifier, login.signal);

        await login.save(credential);
        login.resolve(credential);
      } catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));

        login.reject(failure);
        throw failure;
      }
    },
  };
}
