import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SecretBinding, SecretKey, SecretListEntry } from "@tetherbox/core/app";
import { LinkIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { openAuthWindow } from "../../lib/auth-window.ts";
import {
  deleteSecret,
  invalidateCredentialQueries,
  putSecret,
  secretsQueryOptions,
} from "../../lib/queries.ts";
import { AuthorizationPendingAlert } from "./authorization-pending-alert.tsx";
import { OAuthRedirectUriField } from "./oauth-redirect-uri-field.tsx";

type OAuthClientKeys = { clientId: SecretKey; clientSecret: SecretKey };
type OAuthClientBinding = Extract<SecretBinding, { kind: "daemon" | "mcp-client" }>;

function isSavedClient(entry: SecretListEntry, keys: OAuthClientKeys, binding: OAuthClientBinding) {
  if (entry.key !== keys.clientId) {
    return false;
  }

  return binding.kind === "mcp-client"
    ? entry.binding.kind === "mcp-client" && entry.binding.host === binding.host
    : entry.binding.kind === binding.kind;
}

/** Starts a sign-in with `start`, which resolves to the authorization URL or undefined when there is nothing to open. */
export function OAuthSignInButton({
  label,
  start,
}: {
  label: string;
  start: () => Promise<string | undefined>;
}) {
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: start,
    onSuccess: (url) => {
      if (url !== undefined) {
        setAuthUrl(url);
        openAuthWindow(url);
      }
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
          {mutation.isPending ? "Starting…" : authUrl !== null ? "Reopen sign-in" : label}
        </span>
      </Button>
      {authUrl !== null && <AuthorizationPendingAlert url={authUrl} />}
      {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
    </div>
  );
}

export function OAuthAppSignIn({
  keys,
  binding,
  host,
  signIn,
}: {
  keys: OAuthClientKeys;
  binding: OAuthClientBinding;
  host: string;
  signIn: ReactNode;
}) {
  const secretsQuery = useQuery(secretsQueryOptions);
  const [editing, setEditing] = useState(false);
  const saved = secretsQuery.data?.secrets.some((entry) => isSavedClient(entry, keys, binding));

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
        binding={binding}
        host={host}
        onSaved={() => setEditing(false)}
      />
    );
  }

  return (
    <div className="space-y-2.5">
      {signIn}
      <Button type="button" variant="ghost" size="xs" onClick={() => setEditing(true)}>
        Change OAuth app credentials
      </Button>
    </div>
  );
}

function OAuthAppCredentialsForm({
  keys,
  binding,
  host,
  onSaved,
}: {
  keys: OAuthClientKeys;
  binding: OAuthClientBinding;
  host: string;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const idPrefix = useId();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");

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
