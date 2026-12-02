import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  oauthClientSecretKeys,
  type FileIntegrationRef,
  type IntegrationOAuthSecret,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { currentAppPath } from "../../lib/auth-window.ts";
import { disconnectOAuth, invalidateCredentialQueries } from "../../lib/queries.ts";
import { SettingRow } from "../settings/shared.tsx";
import { withSharedNote } from "./inline-cards.tsx";
import { OAuthAppSignIn, OAuthSignInButton } from "./oauth-app-sign-in.tsx";

function ConnectForm({
  owner,
  secret,
}: {
  owner: FileIntegrationRef;
  secret: IntegrationOAuthSecret;
}) {
  const start = async () =>
    (
      await unwrapJson(
        await appClient.integrations[":kind"][":name"].oauth[":key"].start.$post({
          param: { kind: owner.kind, name: owner.id, key: secret.key },
          query: { returnTo: currentAppPath() },
        }),
      )
    ).authorizationUrl;

  return (
    <OAuthAppSignIn
      keys={oauthClientSecretKeys(secret.key)}
      binding={{ kind: "daemon" }}
      host={new URL(secret.tokenUrl).hostname}
      signIn={<OAuthSignInButton label="Connect" start={start} />}
    />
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
