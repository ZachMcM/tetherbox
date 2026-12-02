import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  oauthClientSecretKeys,
  type FileIntegrationRef,
  type IntegrationOAuthSecret,
} from "@tetherbox/core/app";
import { LinkIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { currentAppPath, openAuthWindow } from "../../lib/auth-window.ts";
import {
  disconnectOAuth,
  invalidateCredentialQueries,
  secretsQueryOptions,
} from "../../lib/queries.ts";
import { SettingRow } from "../settings/shared.tsx";
import { AuthorizationPendingAlert } from "./authorization-pending-alert.tsx";
import { withSharedNote } from "./inline-cards.tsx";
import { OAuthAppCredentialsForm } from "./oauth-app-credentials-form.tsx";

function ConnectButton({
  owner,
  secret,
}: {
  owner: FileIntegrationRef;
  secret: IntegrationOAuthSecret;
}) {
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.integrations[":kind"][":name"].oauth[":key"].start.$post({
          param: { kind: owner.kind, name: owner.id, key: secret.key },
          query: { returnTo: currentAppPath() },
        }),
      ),
    onSuccess: (data) => {
      setAuthUrl(data.authorizationUrl);
      openAuthWindow(data.authorizationUrl);
    },
  });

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
          {mutation.isPending ? "Starting…" : authUrl !== null ? "Reopen sign-in" : "Connect"}
        </span>
      </Button>
      {authUrl !== null && <AuthorizationPendingAlert url={authUrl} />}
      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
    </div>
  );
}

function ConnectForm({
  owner,
  secret,
}: {
  owner: FileIntegrationRef;
  secret: IntegrationOAuthSecret;
}) {
  const keys = oauthClientSecretKeys(secret.key);
  const secretsQuery = useQuery(secretsQueryOptions);
  const [editing, setEditing] = useState(false);
  const saved = secretsQuery.data?.secrets.some(
    (entry) => entry.key === keys.clientId && entry.binding.kind === "daemon",
  );

  if (secretsQuery.isError) {
    return <FieldError>{secretsQuery.error.message}</FieldError>;
  }

  if (saved === undefined) {
    return <p className="text-xs text-muted-foreground">Loading OAuth app credentials…</p>;
  }

  if (!saved || editing) {
    return (
      <OAuthAppCredentialsForm
        keys={keys}
        binding={{ kind: "daemon" }}
        host={new URL(secret.tokenUrl).hostname}
        onSaved={() => setEditing(false)}
      />
    );
  }

  return (
    <div className="space-y-2.5">
      <ConnectButton owner={owner} secret={secret} />
      <Button type="button" variant="ghost" size="xs" onClick={() => setEditing(true)}>
        Change OAuth app credentials
      </Button>
    </div>
  );
}

export function IntegrationOAuthCard({
  owner,
  secret,
  isConnected,
  sharedWith,
}: {
  owner: FileIntegrationRef;
  secret: IntegrationOAuthSecret;
  isConnected: boolean;
  sharedWith: readonly string[];
}) {
  const queryClient = useQueryClient();
  const disconnect = useMutation({
    mutationFn: () => disconnectOAuth(secret.key),
    onSuccess: () => invalidateCredentialQueries(queryClient),
  });

  return (
    <div>
      <SettingRow
        title={<span className="break-all font-mono">{secret.key}</span>}
        description={withSharedNote(
          `OAuth2 sign-in for ${secret.domains.join(", ")} (${secret.scopes.join(" ")})`,
          sharedWith,
        )}
        status={isConnected ? <StatusBadge status="success">Connected</StatusBadge> : undefined}
        control={
          isConnected ? (
            <Button
              size="sm"
              variant="destructive-outline"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate()}
            >
              Disconnect
            </Button>
          ) : null
        }
      />
      <div className="px-4 pb-3.5">
        {!isConnected && <ConnectForm owner={owner} secret={secret} />}
        {disconnect.error !== null && <FieldError>{disconnect.error.message}</FieldError>}
      </div>
    </div>
  );
}
