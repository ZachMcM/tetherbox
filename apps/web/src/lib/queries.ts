import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import type {
  ProfileDetail,
  ProfileId,
  ProfileSecretBinding,
  ProfileSummary,
  SecretKey,
  SecretListEntry,
  VmSecretBinding,
} from "@tetherbox/core/app";
import { appClient, expectOk, getAuthStatus, queryKeys, unwrapJson } from "./api.ts";
import { seedCliInstallJobs } from "./live/cli-store.ts";

export const authQueryOptions = queryOptions({
  queryKey: queryKeys.auth,
  queryFn: getAuthStatus,
});

export const appSettingsQueryOptions = queryOptions({
  queryKey: queryKeys.settings,
  queryFn: async () => unwrapJson(await appClient.settings.$get()),
});

export const profilesQueryOptions = queryOptions({
  queryKey: queryKeys.profiles,
  queryFn: async () => unwrapJson(await appClient.profiles.$get()),
});

export function useProfileSummary(profileId: ProfileId): ProfileSummary | undefined {
  return useQuery(profilesQueryOptions).data?.profiles.find((profile) => profile.id === profileId);
}

export function profileDetailQueryOptions(profileId: string) {
  return queryOptions({
    queryKey: queryKeys.profile(profileId),
    queryFn: async () =>
      unwrapJson(await appClient.profiles[":profileId"].$get({ param: { profileId } })),
  });
}

export const startersQueryOptions = queryOptions({
  queryKey: queryKeys.starters,
  queryFn: async () => unwrapJson(await appClient.starters.$get()),
});

export function cliStatusQueryOptions(profileId: string | undefined) {
  return queryOptions({
    queryKey: [...queryKeys.cliStatus, profileId ?? null] as const,
    queryFn: async () => {
      const result = await unwrapJson(
        await appClient.clis.status.$get({
          query: profileId !== undefined ? { profileId } : {},
        }),
      );

      seedCliInstallJobs(result.clis.flatMap((entry) => entry.installJob ?? []));

      return result;
    },
  });
}

export const sessionsQueryOptions = queryOptions({
  queryKey: queryKeys.sessions,
  queryFn: async () => unwrapJson(await appClient.sessions.$get({ query: {} })),
});

export const secretsQueryOptions = queryOptions({
  queryKey: queryKeys.secrets,
  queryFn: async () => unwrapJson(await appClient.secrets.$get()),
});

export const llmStatusQueryOptions = queryOptions({
  queryKey: queryKeys.llmStatus,
  queryFn: async () => unwrapJson(await appClient.llm.status.$get()),
});

export const llmModelsQueryOptions = queryOptions({
  queryKey: queryKeys.llmModels,
  queryFn: async () => unwrapJson(await appClient.llm.models.$get()),
});

export const oauthPresetsQueryOptions = queryOptions({
  queryKey: queryKeys.oauthPresets,
  queryFn: async () => unwrapJson(await appClient.oauth.presets.$get()),
});

export function profileOAuthLoginsQueryOptions(profileId: string) {
  return queryOptions({
    queryKey: queryKeys.profileOAuthLogins(profileId),
    queryFn: async () =>
      unwrapJson(
        await appClient.profiles[":profileId"].oauth.logins.$get({ param: { profileId } }),
      ),
  });
}

export type SecretScope = { kind: "vm" } | { kind: "profile"; profileId: string };

export function secretListQueryOptions(scope: SecretScope) {
  return queryOptions({
    queryKey: scope.kind === "vm" ? queryKeys.secrets : queryKeys.profileSecrets(scope.profileId),
    queryFn: async (): Promise<{ secrets: SecretListEntry[] }> =>
      scope.kind === "vm"
        ? unwrapJson(await appClient.secrets.$get())
        : unwrapJson(
            await appClient.profiles[":profileId"].secrets.$get({
              param: { profileId: scope.profileId },
            }),
          ),
  });
}

export async function addStarter(input: {
  profileId: string;
  starterId: string;
  config: Record<string, string>;
}): Promise<{ profile: ProfileDetail }> {
  return unwrapJson(
    await appClient.profiles[":profileId"].starters[":starterId"].$post({
      param: { profileId: input.profileId, starterId: input.starterId },
      json: { config: input.config },
    }),
  );
}

export async function putSecret(
  scope: SecretScope,
  input: { key: string; value: string; binding: ProfileSecretBinding },
): Promise<void> {
  const { key, value, binding } = input;

  if (scope.kind === "profile") {
    await unwrapJson(
      await appClient.profiles[":profileId"].secrets[":key"].$put({
        param: { profileId: scope.profileId, key },
        json: { value, binding },
      }),
    );

    return;
  }

  if (binding.kind !== "daemon") {
    throw new Error("VM-wide secrets are daemon-only. Add proxy secrets to a profile.");
  }

  await putVmSecret({ key, value, binding });
}

export async function putVmSecret(input: {
  key: string;
  value: string;
  binding: VmSecretBinding;
}): Promise<void> {
  await unwrapJson(
    await appClient.secrets[":key"].$put({
      param: { key: input.key },
      json: { value: input.value, binding: input.binding },
    }),
  );
}

export async function deleteSecret(scope: SecretScope, key: SecretKey): Promise<void> {
  await expectOk(
    scope.kind === "profile"
      ? await appClient.profiles[":profileId"].secrets[":key"].$delete({
          param: { profileId: scope.profileId, key },
        })
      : await appClient.secrets[":key"].$delete({ param: { key } }),
  );
}

export function invalidateSecretQueries(queryClient: QueryClient, scope: SecretScope): void {
  const queryKeysToRefresh =
    scope.kind === "profile"
      ? [queryKeys.profileSecrets(scope.profileId), queryKeys.profileOAuthLogins(scope.profileId)]
      : [queryKeys.secrets, queryKeys.llmStatus, queryKeys.oauthPresets, queryKeys.llmModels];

  for (const queryKey of queryKeysToRefresh) {
    void queryClient.invalidateQueries({ queryKey });
  }
}
