import { join } from "node:path";
import {
  customOAuthLoginSchema,
  getOAuthPreset,
  getOAuthProvider,
  hostnameSchema,
  oauthPresetSchema,
  oauthProviderSchema,
  oauthScopeModeSchema,
  RpcError,
  secretKeySchema,
  type CustomOAuthLoginInput,
  type OAuthPresetId,
  type OAuthProviderId,
  type OAuthScopeMode,
  type OAuthStatusEntry,
  type ProfileId,
  type SecretKey,
} from "@tetherbox/core";
import { z } from "zod";
import { createKeyedJsonStore, createKeyedLock } from "../file-store.ts";
import {
  createWebOAuthFlowStore,
  postTokenForm,
  type OAuthFlowConfig,
  type OAuthTokenBundle,
  type WebOAuthCallbackInput,
} from "./oauth-flow.ts";
import { profileCredentialsDir } from "./profile-credentials.ts";
import type { SecretStore } from "./secret-store.ts";

const REFRESH_MARGIN_MS = 60_000;

const storedOAuthCredentialBase = {
  secretKey: secretKeySchema,
  scopes: z.tuple([z.string().min(1)], z.string().min(1)),
  domains: z.tuple([hostnameSchema], hostnameSchema),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresAt: z.number(),
};

const storedOAuthCredentialSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("preset"),
    preset: oauthPresetSchema,
    provider: oauthProviderSchema,
    scopeMode: oauthScopeModeSchema,
    ...storedOAuthCredentialBase,
  }),
  z.object({
    kind: z.literal("custom"),
    authorizationUrl: z.string().url(),
    tokenUrl: z.string().url(),
    clientIdSecretKey: secretKeySchema,
    clientSecretSecretKey: secretKeySchema.optional(),
    ...storedOAuthCredentialBase,
  }),
]);

type StoredOAuthCredential = z.infer<typeof storedOAuthCredentialSchema>;

export function createOAuthFileStore(dir: string) {
  return createKeyedJsonStore({
    dir,
    keySchema: secretKeySchema,
    valueSchema: storedOAuthCredentialSchema,
  });
}

export type OAuthLoginSummary =
  | {
      readonly kind: "preset";
      readonly preset: OAuthPresetId;
      readonly provider: OAuthProviderId;
      readonly secretKey: SecretKey;
      readonly scopeMode: OAuthScopeMode;
      readonly scopes: readonly [string, ...string[]];
      readonly domains: readonly [string, ...string[]];
      readonly expiresAt: number;
    }
  | {
      readonly kind: "custom";
      readonly secretKey: SecretKey;
      readonly tokenUrl: string;
      readonly scopes: readonly [string, ...string[]];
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

export interface WebOAuthPresetOptions {
  readonly redirectUri: string;
  readonly scopeMode?: OAuthScopeMode | undefined;
}

export type { WebOAuthCallbackInput };

export interface CompletedOAuthLogin {
  readonly profileId: ProfileId;
  readonly summary: OAuthLoginSummary;
}

export interface OAuthStore {
  startWebPresetLogin(
    profileId: ProfileId,
    presetId: OAuthPresetId,
    options: WebOAuthPresetOptions,
  ): Promise<{ authorizationUrl: string }>;
  startWebCustomLogin(
    profileId: ProfileId,
    input: CustomOAuthLoginInput,
    redirectUri: string,
  ): Promise<{ authorizationUrl: string }>;
  completeWebLogin(callback: WebOAuthCallbackInput): Promise<CompletedOAuthLogin>;
  logout(profileId: ProfileId, target: string): Promise<SecretKey>;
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
  const scopes: [string, ...string[]] = [...entry.scopes];
  const domains: [string, ...string[]] = [...entry.domains];

  switch (entry.kind) {
    case "preset":
      return {
        kind: "preset",
        preset: entry.preset,
        provider: entry.provider,
        secretKey: entry.secretKey,
        scopeMode: entry.scopeMode,
        scopes,
        domains,
        expires: formatExpiry(entry.expiresAt),
      };
    case "custom":
      return {
        kind: "custom",
        secretKey: entry.secretKey,
        tokenUrl: entry.tokenUrl,
        scopes,
        domains,
        expires: formatExpiry(entry.expiresAt),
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
    case "preset":
      return {
        kind: "preset",
        preset: credential.preset,
        provider: credential.provider,
        secretKey: credential.secretKey,
        scopeMode: credential.scopeMode,
        scopes: credential.scopes,
        domains: credential.domains,
        expiresAt: credential.expiresAt,
      };
    case "custom":
      return {
        kind: "custom",
        secretKey: credential.secretKey,
        tokenUrl: credential.tokenUrl,
        scopes: credential.scopes,
        domains: credential.domains,
        expiresAt: credential.expiresAt,
      };
    default: {
      const exhaustive: never = credential;

      return exhaustive;
    }
  }
}

async function readClientCredentials(
  secrets: SecretStore,
  options: {
    label: string;
    clientIdSecretKey: SecretKey;
    clientSecretSecretKey?: SecretKey | undefined;
  },
): Promise<{ clientId: string; clientSecret?: string }> {
  const clientId = await secrets.get(options.clientIdSecretKey);

  if (clientId === undefined) {
    throw new RpcError(
      400,
      `Missing ${options.label} OAuth client ID (${options.clientIdSecretKey}).`,
    );
  }

  if (options.clientSecretSecretKey === undefined) {
    return { clientId: clientId.value };
  }

  const clientSecret = await secrets.get(options.clientSecretSecretKey);

  if (clientSecret === undefined) {
    throw new RpcError(
      400,
      `Missing ${options.label} OAuth client secret (${options.clientSecretSecretKey}).`,
    );
  }

  return { clientId: clientId.value, clientSecret: clientSecret.value };
}

function refreshTargetFor(credential: StoredOAuthCredential) {
  switch (credential.kind) {
    case "preset": {
      const provider = getOAuthProvider(credential.provider);

      return {
        label: provider.label,
        tokenUrl: provider.tokenUrl,
        clientIdSecretKey: provider.clientIdSecretKey,
        clientSecretSecretKey: provider.clientSecretSecretKey,
      };
    }
    case "custom":
      return {
        label: credential.secretKey,
        tokenUrl: credential.tokenUrl,
        clientIdSecretKey: credential.clientIdSecretKey,
        clientSecretSecretKey: credential.clientSecretSecretKey,
      };
    default: {
      const exhaustive: never = credential;

      return exhaustive;
    }
  }
}

async function preparePresetFlow(
  secrets: SecretStore,
  presetId: OAuthPresetId,
  requestedScopeMode?: OAuthScopeMode,
): Promise<PreparedOAuthFlow> {
  const preset = getOAuthPreset(presetId);

  if (preset === undefined) {
    throw new RpcError(400, `unknown OAuth preset "${presetId}"`);
  }

  const provider = getOAuthProvider(preset.provider);
  const scopeMode = requestedScopeMode ?? preset.defaultScopeMode;
  const scopes = preset.scopes[scopeMode];
  const { clientId, clientSecret } = await readClientCredentials(secrets, {
    label: provider.label,
    clientIdSecretKey: provider.clientIdSecretKey,
    clientSecretSecretKey: provider.clientSecretSecretKey,
  });

  return {
    config: {
      label: provider.label,
      authorizationUrl: provider.authorizationUrl,
      tokenUrl: provider.tokenUrl,
      scopes,
      clientId,
      clientSecret,
      extraAuthParams: provider.extraAuthParams,
    },
    buildCredential: (tokens) => ({
      kind: "preset",
      preset: preset.id,
      provider: preset.provider,
      secretKey: preset.secretKey,
      scopeMode,
      scopes: [...scopes],
      domains: [...preset.domains],
      ...tokens,
    }),
  };
}

async function prepareCustomFlow(
  secrets: SecretStore,
  rawInput: CustomOAuthLoginInput,
): Promise<PreparedOAuthFlow> {
  const input = customOAuthLoginSchema.parse(rawInput);
  const { clientId, clientSecret } = await readClientCredentials(secrets, {
    label: input.secretKey,
    clientIdSecretKey: input.clientIdSecretKey,
    clientSecretSecretKey: input.clientSecretSecretKey,
  });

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
      clientIdSecretKey: input.clientIdSecretKey,
      ...(input.clientSecretSecretKey !== undefined
        ? { clientSecretSecretKey: input.clientSecretSecretKey }
        : {}),
      scopes: input.scopes,
      domains: input.domains,
      ...tokens,
    }),
  };
}

interface PendingOAuthLogin {
  readonly profileId: ProfileId;
  readonly buildCredential: (tokens: OAuthTokenBundle) => StoredOAuthCredential;
}

function lockKey(profileId: ProfileId, key: SecretKey): string {
  return `${profileId}/${key}`;
}

function resolveLogoutKey(target: string): SecretKey {
  const preset = getOAuthPreset(target);

  if (preset !== undefined) {
    return preset.secretKey;
  }

  const parsed = secretKeySchema.safeParse(target);

  if (!parsed.success) {
    throw new RpcError(400, `invalid OAuth target "${target}"`);
  }

  return parsed.data;
}

/**
 * Generic OAuth2 authorization-code + PKCE store for daemon-held integration tokens, kept per
 * profile. OAuth app client credentials come from the VM-wide secret store. One JSON file per
 * profile and secret key, readable only by the daemon's OS user. Writes and refreshes per key are
 * serialized so a rotated refresh token is never raced.
 */
export function createOAuthStore(dataDir: string, vmSecrets: SecretStore): OAuthStore {
  const filesFor = (profileId: ProfileId) =>
    createOAuthFileStore(join(profileCredentialsDir(dataDir, profileId), "oauth"));
  const { withLock } = createKeyedLock<string>();
  const webFlows = createWebOAuthFlowStore<PendingOAuthLogin>();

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

      const target = refreshTargetFor(stored);
      const { clientId, clientSecret } = await readClientCredentials(vmSecrets, target);
      const token = await postTokenForm(target.tokenUrl, {
        grant_type: "refresh_token",
        refresh_token: stored.refreshToken,
        client_id: clientId,
        ...(clientSecret !== undefined ? { client_secret: clientSecret } : {}),
      });
      const updated: StoredOAuthCredential = {
        ...stored,
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? stored.refreshToken,
        expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
      };

      await files.write(key, updated);

      return updated;
    });

  return {
    async startWebPresetLogin(profileId, presetId, options) {
      const prepared = await preparePresetFlow(vmSecrets, presetId, options.scopeMode);

      return webFlows.start(prepared.config, options.redirectUri, {
        profileId,
        buildCredential: prepared.buildCredential,
      });
    },
    async startWebCustomLogin(profileId, rawInput, redirectUri) {
      const prepared = await prepareCustomFlow(vmSecrets, rawInput);

      return webFlows.start(prepared.config, redirectUri, {
        profileId,
        buildCredential: prepared.buildCredential,
      });
    },
    async completeWebLogin(callback) {
      const { tokens, payload } = await webFlows.complete(callback);
      const credential = payload.buildCredential(tokens);

      await withLock(lockKey(payload.profileId, credential.secretKey), () =>
        filesFor(payload.profileId).write(credential.secretKey, credential),
      );

      return { profileId: payload.profileId, summary: toSummary(credential) };
    },
    async logout(profileId, target) {
      const key = resolveLogoutKey(target);

      await withLock(lockKey(profileId, key), () => filesFor(profileId).delete(key));

      return key;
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
