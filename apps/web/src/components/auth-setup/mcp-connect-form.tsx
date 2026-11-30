import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { mcpSecretKey, type EntryName } from "@tetherbox/core/app";
import { LinkIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { openAuthWindow } from "../../lib/auth-window.ts";
import { findMcpLogin } from "../../lib/auth-status.ts";
import { profileOAuthLoginsQueryOptions } from "../../lib/queries.ts";
import { AuthorizationPendingAlert } from "./authorization-pending-alert.tsx";
import { SameAccountShortcut } from "./same-account-shortcut.tsx";

export function useMcpLogin(profileId: string, name: EntryName) {
  const loginsQuery = useQuery({
    ...profileOAuthLoginsQueryOptions(profileId),
    refetchOnWindowFocus: "always",
  });
  const logins = loginsQuery.data?.logins;

  return {
    loaded: logins !== undefined,
    login: logins !== undefined ? findMcpLogin(logins, name) : undefined,
    secretKey: mcpSecretKey(name),
  };
}

export function McpConnectForm({ profileId, name }: { profileId: string; name: EntryName }) {
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.profiles[":profileId"].mcp[":name"].oauth.start.$post({
          param: { profileId, name },
        }),
      ),
    onSuccess: (data) => {
      setAuthUrl(data.authorizationUrl);
      openAuthWindow(data.authorizationUrl);
    },
  });

  return (
    <div className="space-y-2.5">
      <SameAccountShortcut
        profileId={profileId}
        credential={{ kind: "oauth", key: mcpSecretKey(name) }}
      />
      <Button
        type="button"
        size="sm"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        <LinkIcon data-icon="inline-start" />
        <span>
          {mutation.isPending ? "Starting…" : authUrl !== null ? "Reopen sign-in" : "Sign in"}
        </span>
      </Button>
      {authUrl !== null && <AuthorizationPendingAlert url={authUrl} />}
      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
    </div>
  );
}
