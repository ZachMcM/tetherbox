import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  mcpClientSecretKeys,
  mcpSecretKey,
  type EntryName,
  type McpServer,
  type ProfileMcpServerSummary,
  type SecretKey,
  type SecretListEntry,
  type ProfileSecretBinding,
} from "@tetherbox/core/app";
import { LinkIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { appClient, expectOk, unwrapJson } from "../../lib/api.ts";
import { currentAppPath, openAuthWindow } from "../../lib/auth-window.ts";
import { findMcpLogin } from "../../lib/auth-status.ts";
import {
  deleteProfileSecret,
  invalidateProfileSecretQueries,
  profileOAuthLoginsQueryOptions,
  profileSecretsQueryOptions,
  putProfileSecret,
  startersQueryOptions,
} from "../../lib/queries.ts";
import { AuthorizationPendingAlert } from "./authorization-pending-alert.tsx";
import { OAuthRedirectUriField } from "./oauth-redirect-uri-field.tsx";
import { SameAccountShortcut } from "./same-account-shortcut.tsx";
import { SecretValueForm } from "./secret-value-form.tsx";

function serverHost(server: McpServer): string {
  return new URL(server.url).hostname;
}

function isPinnedTo(entry: SecretListEntry | undefined, host: string): boolean {
  return entry?.binding.kind === "proxy" && entry.binding.domains.includes(host);
}

export function useMcpConnection(
  profileId: string,
  name: EntryName,
  server: McpServer | undefined,
) {
  const isApiKey = server?.auth.kind === "api-key";
  const loginsQuery = useQuery({
    ...profileOAuthLoginsQueryOptions(profileId),
    enabled: server !== undefined && !isApiKey,
    refetchOnWindowFocus: "always",
  });
  const secretsQuery = useQuery({
    ...profileSecretsQueryOptions(profileId),
    enabled: isApiKey,
  });
  const secretKey = mcpSecretKey(name);

  if (server === undefined) {
    return { loaded: false, connected: false, secretKey };
  }

  if (isApiKey) {
    const secrets = secretsQuery.data?.secrets;

    return {
      loaded: secrets !== undefined,
      connected: isPinnedTo(
        secrets?.find((entry) => entry.key === secretKey),
        serverHost(server),
      ),
      secretKey,
    };
  }

  const logins = loginsQuery.data?.logins;

  return {
    loaded: logins !== undefined,
    connected: logins !== undefined && findMcpLogin(logins, name) !== undefined,
    secretKey,
  };
}

function McpSignInButton(
  props: { profileId: string; name: EntryName } & (
    | { useExistingClient: true }
    | { useExistingClient: false; onClientRequired: () => void }
  ),
) {
  const { profileId, name, useExistingClient } = props;
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.profiles[":profileId"].mcp[":name"].oauth.start.$post({
          param: { profileId, name },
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
  profileId,
  name,
  host,
  onSaved,
}: {
  profileId: string;
  name: EntryName;
  host: string;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const keys = mcpClientSecretKeys(name);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const binding: ProfileSecretBinding = { kind: "mcp-client", host };

  const mutation = useMutation({
    mutationFn: async ({ id, secret }: { id: string; secret: string }) => {
      await putProfileSecret(profileId, { key: keys.clientId, value: id, binding });

      if (secret !== "") {
        await putProfileSecret(profileId, { key: keys.clientSecret, value: secret, binding });
      } else {
        await deleteProfileSecret(profileId, keys.clientSecret);
      }
    },
    onSuccess: () => {
      invalidateProfileSecretQueries(queryClient, profileId);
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
        Add this redirect URI to your OAuth app, then save the app's credentials. This profile keeps
        them and sends them only to {host}.
      </p>
      <OAuthRedirectUriField />
      <Field>
        <FieldLabel htmlFor={`${name}-client-id`} className="text-xs font-normal">
          Client ID
        </FieldLabel>
        <Input
          id={`${name}-client-id`}
          value={clientId}
          onChange={(event) => setClientId(event.target.value)}
          required
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${name}-client-secret`} className="text-xs font-normal">
          Client secret (if the app has one)
        </FieldLabel>
        <Input
          id={`${name}-client-secret`}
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

function McpAppSignIn({
  profileId,
  name,
  server,
}: {
  profileId: string;
  name: EntryName;
  server: McpServer;
}) {
  const host = serverHost(server);
  const keys = mcpClientSecretKeys(name);
  const secretsQuery = useQuery(profileSecretsQueryOptions(profileId));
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
    return (
      <McpAppCredentialsForm
        profileId={profileId}
        name={name}
        host={host}
        onSaved={() => setEditing(false)}
      />
    );
  }

  return (
    <div className="space-y-2.5">
      <McpSignInButton profileId={profileId} name={name} useExistingClient />
      <Button type="button" variant="ghost" size="xs" onClick={() => setEditing(true)}>
        Change OAuth app credentials
      </Button>
    </div>
  );
}

function McpOAuthSignIn({
  profileId,
  name,
  server,
}: {
  profileId: string;
  name: EntryName;
  server: McpServer;
}) {
  const [clientRequired, setClientRequired] = useState(false);
  const [showExistingClient, setShowExistingClient] = useState(false);
  const appSignIn = <McpAppSignIn profileId={profileId} name={name} server={server} />;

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
        profileId={profileId}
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

function useMcpStarterNote(name: EntryName, server: McpServer): string | undefined {
  const startersQuery = useQuery(startersQueryOptions);
  const starter = startersQuery.data?.starters.find(
    (entry) =>
      entry.kind === "mcp" &&
      entry.id === name &&
      (entry.url.kind === "prompt" || entry.url.url === server.url),
  );

  return starter?.kind === "mcp" ? starter.setupNote : undefined;
}

export function McpConnectForm({
  profileId,
  name,
  server,
}: {
  profileId: string;
  name: EntryName;
  server: McpServer;
}) {
  const setupNote = useMcpStarterNote(name, server);

  return (
    <div className="space-y-2.5">
      {setupNote !== undefined && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {setupNote}
        </p>
      )}
      <McpCredentialForm profileId={profileId} name={name} server={server} />
    </div>
  );
}

function McpCredentialForm({
  profileId,
  name,
  server,
}: {
  profileId: string;
  name: EntryName;
  server: McpServer;
}) {
  const secretKey = mcpSecretKey(name);

  if (server.auth.kind === "api-key") {
    return (
      <div className="space-y-2.5">
        <SameAccountShortcut
          profileId={profileId}
          credential={{ kind: "secret", key: secretKey }}
        />
        <SecretValueForm
          profileId={profileId}
          secretKey={secretKey}
          binding={{ kind: "proxy", domains: [serverHost(server)], inject: { kind: "bearer" } }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <SameAccountShortcut profileId={profileId} credential={{ kind: "oauth", key: secretKey }} />
      <McpOAuthSignIn profileId={profileId} name={name} server={server} />
    </div>
  );
}

export function useMcpDisconnect(
  profileId: string,
  entry: ProfileMcpServerSummary,
  secretKey: SecretKey,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () =>
      entry.server.auth.kind === "api-key"
        ? deleteProfileSecret(profileId, secretKey)
        : expectOk(
            await appClient.profiles[":profileId"].oauth[":key"].$delete({
              param: { profileId, key: secretKey },
            }),
          ),
    onSuccess: () => invalidateProfileSecretQueries(queryClient, profileId),
  });
}
