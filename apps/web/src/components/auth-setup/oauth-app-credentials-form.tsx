import { useId, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { SecretBinding, SecretKey } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { deleteSecret, invalidateCredentialQueries, putSecret } from "../../lib/queries.ts";
import { OAuthRedirectUriField } from "./oauth-redirect-uri-field.tsx";

export function OAuthAppCredentialsForm({
  keys,
  binding,
  host,
  onSaved,
}: {
  keys: { clientId: SecretKey; clientSecret: SecretKey };
  binding: SecretBinding;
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
