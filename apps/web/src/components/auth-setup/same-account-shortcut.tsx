import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CredentialRef } from "@tetherbox/core/app";
import { CopyIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { appClient, expectOk, queryKeys, unwrapJson } from "../../lib/api.ts";
import { invalidateSecretQueries, profilesQueryOptions } from "../../lib/queries.ts";

export function SameAccountShortcut({
  profileId,
  credential,
  onCopied,
}: {
  profileId: string;
  credential: CredentialRef;
  onCopied?: () => void;
}) {
  const queryClient = useQueryClient();
  const profilesQuery = useQuery(profilesQueryOptions);
  const sourcesQuery = useQuery({
    queryKey: queryKeys.credentialSources(profileId, credential),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () =>
      unwrapJson(
        await appClient.profiles[":profileId"].credentials.sources.$get({
          param: { profileId },
          query: credential,
        }),
      ),
  });

  const copyMutation = useMutation({
    mutationFn: async (from: string) =>
      expectOk(
        await appClient.profiles[":profileId"].credentials.copy.$post({
          param: { profileId },
          json: { from, credential },
        }),
      ),
    onSuccess: () => {
      invalidateSecretQueries(queryClient, { kind: "profile", profileId });
      void queryClient.invalidateQueries({ queryKey: queryKeys.cliStatus });
      onCopied?.();
    },
  });

  const sources = (sourcesQuery.data?.profileIds ?? []).flatMap((sourceId) => {
    const profile = profilesQuery.data?.profiles.find((entry) => entry.id === sourceId);

    return profile !== undefined ? [profile] : [];
  });

  if (sources.length === 0) {
    return null;
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>Use the same account as</span>
        {sources.map((source) => (
          <Button
            key={source.id}
            type="button"
            variant="outline"
            size="xs"
            disabled={copyMutation.isPending}
            onClick={() => copyMutation.mutate(source.id)}
          >
            <CopyIcon data-icon="inline-start" />
            <span>{source.name}</span>
          </Button>
        ))}
      </div>
      {copyMutation.error !== null && <FieldError>{copyMutation.error.message}</FieldError>}
    </div>
  );
}
