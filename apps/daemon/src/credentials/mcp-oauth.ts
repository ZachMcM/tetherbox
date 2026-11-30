import {
  authorizeMcp,
  selectResource,
  type OAuthClientInformationMixed,
  type OAuthClientProvider,
  type OAuthTokens,
} from "@earendil-works/pi-mcp/oauth";

export class McpOAuthClientRequired extends Error {}

export interface McpAuthState {
  client?: OAuthClientInformationMixed;
  tokens?: OAuthTokens;
  codeVerifier?: string;
  scope?: string;
}

function createProvider(
  auth: McpAuthState,
  redirectUrl: string,
  options: Pick<OAuthClientProvider, "saveDiscoveryState"> & {
    state?: string;
    onRedirect?: (url: URL) => void;
  } = {},
): OAuthClientProvider {
  const { state, onRedirect, saveDiscoveryState } = options;

  return {
    redirectUrl,
    clientMetadata: {
      client_name: "Tetherbox",
      redirect_uris: [redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    ...(state !== undefined && { state: () => state }),
    ...(saveDiscoveryState !== undefined && { saveDiscoveryState }),
    clientInformation: () => auth.client,
    saveClientInformation(client) {
      auth.client = client;
    },
    tokens: () => auth.tokens,
    saveTokens(tokens) {
      auth.tokens = tokens;
    },
    redirectToAuthorization(url) {
      onRedirect?.(url);
    },
    saveCodeVerifier(verifier) {
      auth.codeVerifier = verifier;
    },
    codeVerifier() {
      if (auth.codeVerifier === undefined) {
        throw new Error("the MCP sign-in has no PKCE verifier");
      }

      return auth.codeVerifier;
    },
    invalidateCredentials(kind) {
      if (kind === "all" || kind === "client") {
        delete auth.client;
      }

      if (kind === "all" || kind === "tokens") {
        delete auth.tokens;
      }
    },
  };
}

export async function startMcpAuthorization({
  serverUrl,
  redirectUrl,
  state,
  client,
  scopes,
  authorizationParams = {},
}: {
  serverUrl: string;
  redirectUrl: string;
  state: string;
  client: OAuthClientInformationMixed | undefined;
  scopes?: readonly string[] | undefined;
  authorizationParams?: Readonly<Record<string, string>> | undefined;
}): Promise<{ authorizationUrl: string; auth: McpAuthState }> {
  const scope = scopes?.join(" ");
  const auth: McpAuthState = {
    ...(client !== undefined && { client }),
    ...(scope !== undefined && { scope }),
  };
  let authorizationUrl: string | undefined;
  const result = await authorizeMcp(
    createProvider(auth, redirectUrl, {
      state,
      saveDiscoveryState({ authorizationServerMetadata, resourceMetadata }) {
        if (
          client === undefined &&
          authorizationServerMetadata !== undefined &&
          !authorizationServerMetadata.registration_endpoint
        ) {
          selectResource(serverUrl, resourceMetadata);
          throw new McpOAuthClientRequired();
        }
      },
      onRedirect(url) {
        for (const [param, value] of Object.entries(authorizationParams)) {
          url.searchParams.set(param, value);
        }

        authorizationUrl = url.href;
      },
    }),
    { serverUrl, skipRefresh: true, ...(scope !== undefined && { scope }) },
  );

  if (result !== "REDIRECT" || authorizationUrl === undefined) {
    throw new Error(`${serverUrl} did not ask for a sign-in`);
  }

  return { authorizationUrl, auth };
}

export async function completeMcpAuthorization({
  serverUrl,
  redirectUrl,
  auth,
  code,
  iss,
}: {
  serverUrl: string;
  redirectUrl: string;
  auth: McpAuthState;
  code: string;
  iss: string | undefined;
}): Promise<{ client: OAuthClientInformationMixed; tokens: OAuthTokens }> {
  await authorizeMcp(createProvider(auth, redirectUrl), {
    serverUrl,
    authorizationCode: code,
    authorizationRedirectUrl: redirectUrl,
    ...(auth.scope !== undefined && { scope: auth.scope }),
    ...(iss !== undefined && { iss }),
  });

  if (auth.client === undefined || auth.tokens === undefined) {
    throw new Error(`${serverUrl} returned no tokens`);
  }

  return { client: auth.client, tokens: auth.tokens };
}

export type McpRefreshResult =
  | { readonly kind: "refreshed"; readonly tokens: OAuthTokens }
  | { readonly kind: "signed-out" }
  | { readonly kind: "unavailable" };

/**
 * `authorizeMcp` drops the stored tokens when the server rejects the grant or the client, and keeps
 * them through transient token endpoint errors.
 */
export async function refreshMcpAuthorization({
  serverUrl,
  redirectUrl,
  client,
  tokens,
}: {
  serverUrl: string;
  redirectUrl: string;
  client: OAuthClientInformationMixed;
  tokens: OAuthTokens;
}): Promise<McpRefreshResult> {
  const auth: McpAuthState = { client, tokens };
  const result = await authorizeMcp(createProvider(auth, redirectUrl), {
    serverUrl,
    refreshOnly: true,
  });

  if (result === "AUTHORIZED" && auth.tokens !== undefined && auth.tokens !== tokens) {
    return { kind: "refreshed", tokens: auth.tokens };
  }

  return auth.tokens === undefined || tokens.refresh_token === undefined
    ? { kind: "signed-out" }
    : { kind: "unavailable" };
}
