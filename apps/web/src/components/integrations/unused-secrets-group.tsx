import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UnusedSecret } from "@tetherbox/core/app";
import { Trash2Icon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@tetherbox/ui/components/alert-dialog";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { describeSecretBinding } from "../../lib/auth-status.ts";
import {
  deleteSecret,
  disconnectOAuth,
  invalidateCredentialQueries,
  unusedSecretsQueryOptions,
} from "../../lib/queries.ts";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";

function describeUnused(entry: UnusedSecret): string {
  return entry.kind === "oauth"
    ? `OAuth2 sign-in for ${entry.domains.join(", ")}`
    : describeSecretBinding(entry.binding);
}

export function UnusedSecretsGroup() {
  const queryClient = useQueryClient();
  const query = useQuery(unusedSecretsQueryOptions);
  const remove = useMutation({
    mutationFn: (entry: UnusedSecret) =>
      entry.kind === "oauth" ? disconnectOAuth(entry.key) : deleteSecret(entry.key),
    onSuccess: () => invalidateCredentialQueries(queryClient),
  });
  const unused = query.data?.unused ?? [];

  if (query.error !== null) {
    return (
      <SettingGroup title="Unused secrets">
        <div className="px-4 py-3">
          <FieldError>{query.error.message}</FieldError>
        </div>
      </SettingGroup>
    );
  }

  if (unused.length === 0) {
    return null;
  }

  return (
    <SettingGroup
      title="Unused secrets"
      description="Stored on this VM, but no installed integration or webhook declares them."
    >
      {unused.map((entry) => (
        <SettingRow
          key={`${entry.kind}:${entry.key}`}
          title={<span className="break-all font-mono">{entry.key}</span>}
          description={describeUnused(entry)}
          control={
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    variant="destructive"
                    size="icon-xs"
                    aria-label={`Delete ${entry.key}`}
                    title={`Delete ${entry.key}`}
                    disabled={remove.isPending}
                  />
                }
              >
                <Trash2Icon />
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete {entry.key}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    An integration that declares <code>{entry.key}</code> later will need it set
                    again.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => remove.mutate(entry)}>
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          }
        />
      ))}
      {remove.error !== null && (
        <div className="px-4 py-3">
          <FieldError>{remove.error.message}</FieldError>
        </div>
      )}
    </SettingGroup>
  );
}
