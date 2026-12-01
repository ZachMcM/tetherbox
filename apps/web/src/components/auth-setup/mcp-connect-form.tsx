import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  mcpClientSecretKeys,
  mcpSecretKey,
  type EntryName,
  type McpServer,
  type InstalledIntegration,
  type SecretListEntry,
  type SecretBinding,
} from "@tetherbox/core/app";
import { LinkIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { appClient, expectOk, unwrapJson } from "../../lib/api.ts";
import { currentAppPath, openAuthWindow } from "../../lib/auth-window.ts";
import { findMcpLogin } from "../../lib/auth-status.ts";
import {
  deleteSecret,
  invalidateCredentialQueries,
  oauthLoginsQueryOptions,
  secretsQueryOptions,
  putSecret,
} from "../../lib/queries.ts";
import { AuthorizationPendingAlert } from "./authorization-pending-alert.tsx";
import { OAuthRedirectUriField } from "./oauth-redirect-uri-field.tsx";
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
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.integrations.mcp[":name"].oauth.start.$post({
          param: { name },
          query: {
            returnTo: currentAppPath(),
            ...(useExistingClient && { client: "existing" as const }),
          },
        }),
      ),
    onSuccess: (data) => {
      if (data.kind === "client-required") {
        if (!props.useExistingClient) {
          props.onClientRequired();
        }

        return;
      }

      setAuthUrl(data.authorizationUrl);
      openAuthWindow(data.authorizationUrl);
    },
  });

  const signInLabel = useExistingClient ? "Sign in with this OAuth app" : "Sign in";

  return (
    <div className="space-y-2.5">
      <Button
        type="button"
        size="sm"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        <LinkIcon data-icon="inline-start" />
        <span>
          {mutation.isPending ? "Starting…" : authUrl !== null ? "Reopen sign-in" : signInLabel}
        </span>
      </Button>
      {authUrl !== null && <AuthorizationPendingAlert url={authUrl} />}
      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
    </div>
  );
}

function McpAppCredentialsForm({
  name,
  host,
  onSaved,
}: {
  name: EntryName;
  host: string;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const keys = mcpClientSecretKeys(name);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const binding: SecretBinding = { kind: "mcp-client", host };

  const mutation = useMutation({
    mutationFn: async ({ id, secret }: { id: string; secret: string }) => {
      await putSecret({ key: keys.clientId, value: id, binding });

      if (secret !== "") {
        await putSecret({ key: keys.clientSecret, value: secret, binding });
      } else {
        await deleteSecret(keys.clientSecret);
      }
    },
    onSuccess: () => {
      invalidateCredentialQueries(queryClient);
      onSaved();
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    mutation.mutate({ id: clientId.trim(), secret: clientSecret.trim() });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      <p className="text-xs text-muted-foreground">
        Add this redirect URI to your OAuth app, then save the app's credentials. Tetherbox keeps
        them and sends them only to {host}.
      </p>
      <OAuthRedirectUriField />
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-client-id`} className="text-xs font-normal">
          Client ID
        </FieldLabel>
        <Input
          id={`${idPrefix}-client-id`}
          value={clientId}
          onChange={(event) => setClientId(event.target.value)}
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-client-secret`} className="text-xs font-normal">
          Client secret (if the app has one)
        </FieldLabel>
        <Input
          id={`${idPrefix}-client-secret`}
          type="password"
          value={clientSecret}
          onChange={(event) => setClientSecret(event.target.value)}
        />
      </Field>
      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
      <Button type="submit" size="sm" disabled={mutation.isPending || clientId.trim() === ""}>
        {mutation.isPending ? "Saving…" : "Save app credentials"}
      </Button>
    </form>
  );
}

function McpAppSignIn({ name, server }: { name: EntryName; server: McpServer }) {
  const host = serverHost(server);
  const keys = mcpClientSecretKeys(name);
  const secretsQuery = useQuery(secretsQueryOptions);
  const [editing, setEditing] = useState(false);
  const saved = secretsQuery.data?.secrets.some(
    (entry) =>
      entry.key === keys.clientId &&
      entry.binding.kind === "mcp-client" &&
      entry.binding.host === host,
  );

  if (secretsQuery.isError) {
    return <FieldError>{secretsQuery.error.message}</FieldError>;
  }

  if (saved === undefined) {
    return <p className="text-xs text-muted-foreground">Loading OAuth app credentials…</p>;
  }

  if (!saved || editing) {
    return <McpAppCredentialsForm name={name} host={host} onSaved={() => setEditing(false)} />;
  }

  return (
    <div className="space-y-2.5">
      <McpSignInButton name={name} useExistingClient />
      <Button type="button" variant="ghost" size="xs" onClick={() => setEditing(true)}>
        Change OAuth app credentials
      </Button>
    </div>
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
      entry.server.auth.kind === "api-key"
        ? deleteSecret(secretKey)
        : expectOk(
            await appClient.oauth[":key"].$delete({
              param: { key: secretKey },
            }),
          ),
    onSuccess: () => invalidateCredentialQueries(queryClient),
  });
}
