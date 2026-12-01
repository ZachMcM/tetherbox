import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { OAuthClientInformationMixed, OAuthTokens } from "@earendil-works/pi-mcp/oauth";
import {
  customOAuthLoginSchema,
  hostnameSchema,
  mcpClientSecretKeys,
  mcpSecretKey,
  RpcError,
  secretKeySchema,
  type CustomOAuthLoginInput,
  type EntryName,
  type McpAuth,
  type McpOAuthStartResult,
  type OAuthStatusEntry,
  type ProfileId,
  type SecretKey,
} from "@tetherbox/core";
import { z } from "zod";
import { createKeyedJsonStore, createKeyedLock } from "../file-store.ts";
import {
  createWebOAuthFlowStore,
  OAUTH_LOGIN_TIMEOUT_MS,
  postTokenForm,
  type OAuthFlowConfig,
  type OAuthTokenBundle,
  type WebOAuthCallbackInput,
} from "./oauth-flow.ts";
import {
  completeMcpAuthorization,
  McpOAuthClientRequired,
  refreshMcpAuthorization,
  startMcpAuthorization,
  type McpAuthState,
} from "./mcp-oauth.ts";
import { profileCredentialsDir } from "./profile-credentials.ts";
import type { ProfileSecretStores, SecretStore, StoredSecret } from "./secret-store.ts";

const REFRESH_MARGIN_MS = 60_000;

const storedOAuthCredentialSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("custom"),
    secretKey: secretKeySchema,
    authorizationUrl: z.string().url(),
    tokenUrl: z.string().url(),
    clientId: z.string().min(1),
    clientSecret: z.string().min(1).optional(),
    scopes: z.tuple([z.string().min(1)], z.string().min(1)),
    domains: z.tuple([hostnameSchema], hostnameSchema),
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    expiresAt: z.number(),
  }),
  z.object({
    kind: z.literal("mcp"),
    secretKey: secretKeySchema,
    serverUrl: z.url(),
    redirectUri: z.url(),
    domains: z.tuple([hostnameSchema], hostnameSchema),
    clientId: z.string().min(1),
    clientSecret: z.string().min(1).optional(),
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1).optional(),
    scope: z.string().optional(),
    expiresAt: z.number(),
  }),
]);

type StoredOAuthCredential = z.infer<typeof storedOAuthCredentialSchema>;
type McpOAuthCredential = Extract<StoredOAuthCredential, { kind: "mcp" }>;
type CustomOAuthCredential = Extract<StoredOAuthCredential, { kind: "custom" }>;

const NO_EXPIRY = Number.MAX_SAFE_INTEGER;

interface PendingMcpLogin {
  readonly profileId: ProfileId;
  readonly returnTo: string | undefined;
  readonly secretKey: SecretKey;
  readonly serverUrl: string;
  readonly redirectUri: string;
  readonly auth: McpAuthState;
  readonly usesAppClient: boolean;
  readonly expiresAt: number;
}

function expiresAtFor(tokens: OAuthTokens): number {
  return tokens.expires_in !== undefined ? Date.now() + tokens.expires_in * 1000 : NO_EXPIRY;
}

function mcpCredential(
  base: Pick<McpOAuthCredential, "secretKey" | "serverUrl" | "redirectUri" | "domains">,
  client: OAuthClientInformationMixed,
  tokens: OAuthTokens,
): McpOAuthCredential {
  return {
    kind: "mcp",
    ...base,
    clientId: client.client_id,
    ...(client.client_secret !== undefined && { clientSecret: client.client_secret }),
    accessToken: tokens.access_token,
    ...(tokens.refresh_token !== undefined && { refreshToken: tokens.refresh_token }),
    ...(tokens.scope !== undefined && { scope: tokens.scope }),
    expiresAt: expiresAtFor(tokens),
  };
}

async function registeredMcpClient(
  secrets: SecretStore,
  server: { name: EntryName; url: string; auth: McpAuth },
): Promise<OAuthClientInformationMixed | undefined> {
  switch (server.auth.kind) {
    case "oauth":
      return undefined;
    case "api-key":
      throw new RpcError(400, `MCP server "${server.name}" uses an API key, not a sign-in`);
    case "oauth-client": {
      const host = new URL(server.url).hostname;
      const keys = mcpClientSecretKeys(server.name);
      const forThisHost = (secret: StoredSecret | undefined) =>
        secret?.binding.kind === "mcp-client" && secret.binding.host === host ? secret : undefined;
      const clientId = forThisHost(await secrets.get(keys.clientId));
      const clientSecret = forThisHost(await secrets.get(keys.clientSecret));

      if (clientId === undefined) {
        throw new RpcError(400, `Save the OAuth app's client ID for ${host} first.`);
      }

      return {
        client_id: clientId.value,
        ...(clientSecret !== undefined && { client_secret: clientSecret.value }),
      };
    }
    default: {
      const exhaustive: never = server.auth;

      return exhaustive;
    }
  }
}

function mcpClient(credential: McpOAuthCredential): OAuthClientInformationMixed {
  return {
    client_id: credential.clientId,
    ...(credential.clientSecret !== undefined && { client_secret: credential.clientSecret }),
  };
}

async function refreshMcpCredential(
  credential: McpOAuthCredential,
): Promise<McpOAuthCredential | "signed-out" | "unavailable"> {
  const client = mcpClient(credential);
  const result = await refreshMcpAuthorization({
    serverUrl: credential.serverUrl,
    redirectUrl: credential.redirectUri,
    client,
    tokens: {
      access_token: credential.accessToken,
      token_type: "Bearer",
      ...(credential.refreshToken !== undefined && { refresh_token: credential.refreshToken }),
      ...(credential.scope !== undefined && { scope: credential.scope }),
    },
  });

  return result.kind === "refreshed"
    ? mcpCredential(credential, client, result.tokens)
    : result.kind;
}

async function refreshCustomCredential(
  credential: CustomOAuthCredential,
): Promise<CustomOAuthCredential> {
  const token = await postTokenForm(credential.tokenUrl, {
    grant_type: "refresh_token",
    refresh_token: credential.refreshToken,
    client_id: credential.clientId,
    ...(credential.clientSecret !== undefined && { client_secret: credential.clientSecret }),
  });

  return {
    ...credential,
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? credential.refreshToken,
    expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
  };
}

function createOAuthFileStore(dir: string) {
  return createKeyedJsonStore({
    dir,
    keySchema: secretKeySchema,
    valueSchema: storedOAuthCredentialSchema,
  });
}

export type OAuthLoginSummary =
  | {
      readonly kind: "custom";
      readonly secretKey: SecretKey;
      readonly tokenUrl: string;
      readonly scopes: readonly [string, ...string[]];
      readonly domains: readonly [string, ...string[]];
      readonly expiresAt: number;
    }
  | {
      readonly kind: "mcp";
      readonly secretKey: SecretKey;
      readonly serverUrl: string;
      readonly domains: readonly [string, ...string[]];
      readonly expiresAt: number;
    };

export interface OAuthAccess {
  readonly token: string;
  readonly domains: readonly [string, ...string[]];
}

export interface OAuthAccessOptions {
  readonly staleToken?: string;
}

export type { WebOAuthCallbackInput };

export interface CompletedOAuthLogin {
  readonly profileId: ProfileId;
  readonly summary: OAuthLoginSummary;
}

export interface WebLoginRedirect {
  readonly redirectUri: string;
  readonly returnTo: string | undefined;
}

export interface OAuthStore {
  startWebCustomLogin(
    profileId: ProfileId,
    input: CustomOAuthLoginInput,
    redirect: WebLoginRedirect,
  ): Promise<{ authorizationUrl: string }>;
  startWebMcpLogin(
    profileId: ProfileId,
    server: { name: EntryName; url: string; auth: McpAuth },
    redirect: WebLoginRedirect,
  ): Promise<McpOAuthStartResult>;
  /** The app path the user started a pending web login from, so the callback page can link back to it. */
  webLoginReturnPath(state: string | null): string | undefined;
  completeWebLogin(callback: WebOAuthCallbackInput): Promise<CompletedOAuthLogin>;
  logout(profileId: ProfileId, key: SecretKey): Promise<void>;
  list(profileId: ProfileId): Promise<OAuthLoginSummary[]>;
  has(profileId: ProfileId, secretKey: SecretKey): Promise<boolean>;
  copy(from: ProfileId, to: ProfileId, secretKey: SecretKey): Promise<boolean>;
  access(
    profileId: ProfileId,
    secretKey: SecretKey,
    options?: OAuthAccessOptions,
  ): Promise<OAuthAccess | undefined>;
}

interface PreparedOAuthFlow {
  readonly config: OAuthFlowConfig;
  readonly buildCredential: (tokens: OAuthTokenBundle) => StoredOAuthCredential;
}

export function formatExpiry(expires: number): string {
  const date = new Date(expires);

  return Number.isNaN(date.getTime()) ? "never" : date.toISOString();
}

export function toOAuthStatusEntry(entry: OAuthLoginSummary): OAuthStatusEntry {
  const domains: [string, ...string[]] = [...entry.domains];

  switch (entry.kind) {
    case "custom":
      return {
        kind: "custom",
        secretKey: entry.secretKey,
        tokenUrl: entry.tokenUrl,
        scopes: [...entry.scopes],
        domains,
        expires: formatExpiry(entry.expiresAt),
      };
    case "mcp":
      return {
        kind: "mcp",
        secretKey: entry.secretKey,
        serverUrl: entry.serverUrl,
        domains,
        expires: entry.expiresAt === NO_EXPIRY ? "never" : formatExpiry(entry.expiresAt),
      };
    default: {
      const exhaustive: never = entry;

      return exhaustive;
    }
  }
}

function isFresh(credential: StoredOAuthCredential): boolean {
  return credential.expiresAt - Date.now() > REFRESH_MARGIN_MS;
}

function toSummary(credential: StoredOAuthCredential): OAuthLoginSummary {
  switch (credential.kind) {
    case "custom":
      return {
        kind: "custom",
        secretKey: credential.secretKey,
        tokenUrl: credential.tokenUrl,
        scopes: credential.scopes,
        domains: credential.domains,
        expiresAt: credential.expiresAt,
      };
    case "mcp":
      return {
        kind: "mcp",
        secretKey: credential.secretKey,
        serverUrl: credential.serverUrl,
        domains: credential.domains,
        expiresAt: credential.expiresAt,
      };
    default: {
      const exhaustive: never = credential;

      return exhaustive;
    }
  }
}

async function readSecretValue(
  secrets: SecretStore,
  key: SecretKey,
  label: string,
): Promise<string> {
  const secret = await secrets.get(key);

  if (secret === undefined) {
    throw new RpcError(400, `Missing ${label} (${key}).`);
  }

  return secret.value;
}

async function prepareCustomFlow(
  secrets: SecretStore,
  rawInput: CustomOAuthLoginInput,
): Promise<PreparedOAuthFlow> {
  const input = customOAuthLoginSchema.parse(rawInput);
  const clientId = await readSecretValue(
    secrets,
    input.clientIdSecretKey,
    `${input.secretKey} OAuth client ID`,
  );
  const clientSecret =
    input.clientSecretSecretKey === undefined
      ? undefined
      : await readSecretValue(
          secrets,
          input.clientSecretSecretKey,
          `${input.secretKey} OAuth client secret`,
        );

  return {
    config: {
      label: input.secretKey,
      authorizationUrl: input.authorizationUrl,
      tokenUrl: input.tokenUrl,
      scopes: input.scopes,
      clientId,
      clientSecret,
      extraAuthParams: input.extraAuthParams,
    },
    buildCredential: (tokens) => ({
      kind: "custom",
      secretKey: input.secretKey,
      authorizationUrl: input.authorizationUrl,
      tokenUrl: input.tokenUrl,
      clientId,
      ...(clientSecret !== undefined && { clientSecret }),
      scopes: input.scopes,
      domains: input.domains,
      ...tokens,
    }),
  };
}

interface PendingOAuthLogin {
  readonly profileId: ProfileId;
  readonly returnTo: string | undefined;
  readonly buildCredential: (tokens: OAuthTokenBundle) => StoredOAuthCredential;
}

function lockKey(profileId: ProfileId, key: SecretKey): string {
  return `${profileId}/${key}`;
}

/**
 * Generic OAuth2 authorization-code + PKCE store for daemon-held integration tokens, kept per
 * profile. OAuth app client credentials are read from the profile's secret store and stored with
 * each login. One JSON file per profile and secret key, readable only by the daemon's OS user.
 * Writes and refreshes per key are serialized so a rotated refresh token is never raced.
 */
export function createOAuthStore(dataDir: string, profileSecrets: ProfileSecretStores): OAuthStore {
  const filesFor = (profileId: ProfileId) =>
    createOAuthFileStore(join(profileCredentialsDir(dataDir, profileId), "oauth"));
  const { withLock } = createKeyedLock<string>();
  const webFlows = createWebOAuthFlowStore<PendingOAuthLogin>();
  const mcpFlows = new Map<string, PendingMcpLogin>();

  const completeMcpLogin = async (
    pending: PendingMcpLogin,
    callback: WebOAuthCallbackInput,
  ): Promise<CompletedOAuthLogin> => {
    if (pending.expiresAt < Date.now()) {
      throw new Error("The sign-in expired. Start it again from Tetherbox.");
    }

    if (callback.error !== null) {
      throw new Error(callback.errorDescription ?? callback.error);
    }

    if (callback.code === null) {
      throw new Error("The authorization server returned no code.");
    }

    const { client, tokens } = await completeMcpAuthorization({
      serverUrl: pending.serverUrl,
      redirectUrl: pending.redirectUri,
      auth: pending.auth,
      code: callback.code,
      iss: callback.iss ?? undefined,
    }).catch((error: unknown) => {
      if (!pending.usesAppClient) {
        throw error;
      }

      throw new Error(
        `The server refused the sign-in. Check the OAuth app's client ID and secret in Tetherbox, then sign in again. (${error instanceof Error ? error.message : String(error)})`,
        { cause: error },
      );
    });
    const credential = mcpCredential(
      {
        secretKey: pending.secretKey,
        serverUrl: pending.serverUrl,
        redirectUri: pending.redirectUri,
        domains: [hostnameSchema.parse(new URL(pending.serverUrl).hostname)],
      },
      client,
      tokens,
    );

    await withLock(lockKey(pending.profileId, credential.secretKey), () =>
      filesFor(pending.profileId).write(credential.secretKey, credential),
    );

    return { profileId: pending.profileId, summary: toSummary(credential) };
  };

  const refresh = (profileId: ProfileId, key: SecretKey, staleToken?: string) =>
    withLock(lockKey(profileId, key), async (): Promise<StoredOAuthCredential | undefined> => {
      const files = filesFor(profileId);
      const stored = await files.read(key);

      if (stored === undefined) {
        return undefined;
      }

      if (isFresh(stored) && (staleToken === undefined || stored.accessToken !== staleToken)) {
        return stored;
      }

      if (stored.kind === "mcp") {
        const updated = await refreshMcpCredential(stored);

        if (updated === "signed-out") {
          await files.delete(key);

          return undefined;
        }

        if (updated === "unavailable") {
          return stored;
        }

        await files.write(key, updated);

        return updated;
      }

      const updated = await refreshCustomCredential(stored);

      await files.write(key, updated);

      return updated;
    });

  return {
    async startWebCustomLogin(profileId, rawInput, { redirectUri, returnTo }) {
      const prepared = await prepareCustomFlow(profileSecrets(profileId), rawInput);

      return webFlows.start(prepared.config, redirectUri, {
        profileId,
        returnTo,
        buildCredential: prepared.buildCredential,
      });
    },
    async startWebMcpLogin(profileId, server, { redirectUri, returnTo }) {
      for (const [state, pending] of mcpFlows) {
        if (pending.expiresAt < Date.now()) {
          mcpFlows.delete(state);
        }
      }

      const state = randomBytes(24).toString("base64url");

      try {
        const { authorizationUrl, auth } = await startMcpAuthorization({
          serverUrl: server.url,
          redirectUrl: redirectUri,
          state,
          client: await registeredMcpClient(profileSecrets(profileId), server),
          ...(server.auth.kind !== "api-key" && {
            scopes: server.auth.scopes,
            authorizationParams: server.auth.authorizationParams,
          }),
        });

        mcpFlows.set(state, {
          profileId,
          returnTo,
          secretKey: mcpSecretKey(server.name),
          serverUrl: server.url,
          redirectUri,
          auth,
          usesAppClient: server.auth.kind === "oauth-client",
          expiresAt: Date.now() + OAUTH_LOGIN_TIMEOUT_MS,
        });

        return { kind: "redirect", authorizationUrl };
      } catch (error) {
        if (error instanceof McpOAuthClientRequired) {
          return { kind: "client-required" };
        }

        throw error;
      }
    },
    webLoginReturnPath(state) {
      if (state === null) {
        return undefined;
      }

      return mcpFlows.get(state)?.returnTo ?? webFlows.pendingPayload(state)?.returnTo;
    },
    async completeWebLogin(callback) {
      const mcpLogin = callback.state !== null ? mcpFlows.get(callback.state) : undefined;

      if (callback.state !== null && mcpLogin !== undefined) {
        mcpFlows.delete(callback.state);

        return completeMcpLogin(mcpLogin, callback);
      }

      const { tokens, payload } = await webFlows.complete(callback);
      const credential = payload.buildCredential(tokens);

      await withLock(lockKey(payload.profileId, credential.secretKey), () =>
        filesFor(payload.profileId).write(credential.secretKey, credential),
      );

      return { profileId: payload.profileId, summary: toSummary(credential) };
    },
    async logout(profileId, key) {
      await withLock(lockKey(profileId, key), () => filesFor(profileId).delete(key));
    },
    async list(profileId) {
      return (await filesFor(profileId).entries()).map(({ value }) => toSummary(value));
    },
    has: async (profileId, key) => (await filesFor(profileId).read(key)) !== undefined,
    async copy(from, to, key) {
      const credential = await withLock(lockKey(from, key), () => filesFor(from).read(key));

      if (credential === undefined) {
        return false;
      }

      await withLock(lockKey(to, key), () => filesFor(to).write(key, credential));

      return true;
    },
    async access(profileId, key, options) {
      const stored = await filesFor(profileId).read(key);

      if (stored === undefined) {
        return undefined;
      }

      const credential =
        options?.staleToken === undefined && isFresh(stored)
          ? stored
          : await refresh(profileId, key, options?.staleToken);

      if (credential === undefined) {
        return undefined;
      }

      return { token: credential.accessToken, domains: credential.domains };
    },
  };
}
