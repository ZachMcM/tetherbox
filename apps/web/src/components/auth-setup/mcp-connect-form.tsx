import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  mcpClientSecretKeys,
  mcpSecretKey,
  type EntryName,
  type McpServer,
  type InstalledIntegration,
  type SecretListEntry,
} from "@tetherbox/core/app";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { currentAppPath } from "../../lib/auth-window.ts";
import { findMcpLogin } from "../../lib/auth-status.ts";
import {
  deleteSecret,
  disconnectOAuth,
  invalidateCredentialQueries,
  oauthLoginsQueryOptions,
  secretsQueryOptions,
} from "../../lib/queries.ts";
import { OAuthAppSignIn, OAuthSignInButton } from "./oauth-app-sign-in.tsx";
import { SecretValueForm } from "./secret-value-form.tsx";

function serverHost(server: McpServer): string {
  return new URL(server.url).hostname;
}

function isPinnedTo(entry: SecretListEntry | undefined, host: string): boolean {
  return entry?.binding.kind === "proxy" && entry.binding.domains.includes(host);
}

export type InstalledMcpServer = Extract<InstalledIntegration, { kind: "mcp" }>;

export function useMcpConnection(entry: InstalledMcpServer | undefined) {
  const server = entry?.server;
  const isApiKey = server?.auth.kind === "api-key";
  const loginsQuery = useQuery({
    ...oauthLoginsQueryOptions,
    enabled: server !== undefined && !isApiKey,
    refetchOnWindowFocus: "always",
  });
  const secretsQuery = useQuery({
    ...secretsQueryOptions,
    enabled: isApiKey,
  });

  if (entry === undefined) {
    return { loaded: false, connected: false, error: null };
  }

  const { name } = entry;
  const secretKey = mcpSecretKey(name);

  if (isApiKey) {
    const secrets = secretsQuery.data?.secrets;

    return {
      loaded: secrets !== undefined,
      error: secretsQuery.error,
      connected: isPinnedTo(
        secrets?.find((secret) => secret.key === secretKey),
        serverHost(entry.server),
      ),
    };
  }

  const logins = loginsQuery.data?.logins;

  return {
    loaded: logins !== undefined,
    error: loginsQuery.error,
    connected: logins !== undefined && findMcpLogin(logins, name) !== undefined,
  };
}

function McpSignInButton(
  props: { name: EntryName } & (
    | { useExistingClient: true }
    | { useExistingClient: false; onClientRequired: () => void }
  ),
) {
  const { name, useExistingClient } = props;

  return (
    <OAuthSignInButton
      label={useExistingClient ? "Sign in with this OAuth app" : "Sign in"}
      start={async () => {
        const result = await unwrapJson(
          await appClient.integrations.mcp[":name"].oauth.start.$post({
            param: { name },
            query: {
              returnTo: currentAppPath(),
              ...(useExistingClient && { client: "existing" as const }),
            },
          }),
        );

        if (result.kind === "redirect") {
          return result.authorizationUrl;
        }

        if (!props.useExistingClient) {
          props.onClientRequired();
        }

        return undefined;
      }}
    />
  );
}

function McpAppSignIn({ name, server }: { name: EntryName; server: McpServer }) {
  const host = serverHost(server);

  return (
    <OAuthAppSignIn
      keys={mcpClientSecretKeys(name)}
      binding={{ kind: "mcp-client", host }}
      host={host}
      signIn={<McpSignInButton name={name} useExistingClient />}
    />
  );
}

function McpOAuthSignIn({ name, server }: { name: EntryName; server: McpServer }) {
  const [clientRequired, setClientRequired] = useState(false);
  const [showExistingClient, setShowExistingClient] = useState(false);
  const appSignIn = <McpAppSignIn name={name} server={server} />;

  if (clientRequired || server.auth.kind === "oauth-client") {
    return (
      <div className="space-y-2.5">
        <p className="text-xs text-muted-foreground">
          This server requires a pre-registered OAuth app.
        </p>
        {appSignIn}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <McpSignInButton
        name={name}
        useExistingClient={false}
        onClientRequired={() => setClientRequired(true)}
      />
      <details onToggle={(event) => setShowExistingClient(event.currentTarget.open)}>
        <summary className="cursor-pointer text-xs text-muted-foreground">
          Use an existing OAuth client ID
        </summary>
        {showExistingClient && <div className="pt-2.5">{appSignIn}</div>}
      </details>
    </div>
  );
}

export function McpConnectForm({ name, server }: { name: EntryName; server: McpServer }) {
  const secretKey = mcpSecretKey(name);

  if (server.auth.kind === "api-key") {
    return (
      <div className="space-y-2.5">
        <SecretValueForm
          secretKey={secretKey}
          binding={{ kind: "proxy", domains: [serverHost(server)], inject: { kind: "bearer" } }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <McpOAuthSignIn name={name} server={server} />
    </div>
  );
}

export function useMcpDisconnect(entry: InstalledMcpServer) {
  const queryClient = useQueryClient();
  const secretKey = mcpSecretKey(entry.name);

  return useMutation({
    mutationFn: async () =>
      entry.server.auth.kind === "api-key" ? deleteSecret(secretKey) : disconnectOAuth(secretKey),
    onSuccess: () => invalidateCredentialQueries(queryClient),
  });
}
