import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import type {
  ProfileDetail,
  ProfileId,
  ProfileSecretBinding,
  ProfileSummary,
  SecretKey,
  SecretListEntry,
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

export function cliStatusQueryOptions(profileId: string) {
  return queryOptions({
    queryKey: [...queryKeys.cliStatus, profileId] as const,
    queryFn: async () => {
      const result = await unwrapJson(
        await appClient.clis.status.$get({
          query: { profileId },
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

export const activeSessionsQueryOptions = queryOptions({
  ...sessionsQueryOptions,
  select: (data) => data.sessions.filter((session) => session.archivedAt === null),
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

export function profileOAuthLoginsQueryOptions(profileId: string) {
  return queryOptions({
    queryKey: queryKeys.profileOAuthLogins(profileId),
    queryFn: async () =>
      unwrapJson(
        await appClient.profiles[":profileId"].oauth.logins.$get({ param: { profileId } }),
      ),
  });
}

export function profileSecretsQueryOptions(profileId: string) {
  return queryOptions({
    queryKey: queryKeys.profileSecrets(profileId),
    queryFn: async (): Promise<{ secrets: SecretListEntry[] }> =>
      unwrapJson(await appClient.profiles[":profileId"].secrets.$get({ param: { profileId } })),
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

export async function putProfileSecret(
  profileId: string,
  input: { key: string; value: string; binding: ProfileSecretBinding },
): Promise<void> {
  await unwrapJson(
    await appClient.profiles[":profileId"].secrets[":key"].$put({
      param: { profileId, key: input.key },
      json: { value: input.value, binding: input.binding },
    }),
  );
}

export async function deleteProfileSecret(profileId: string, key: SecretKey): Promise<void> {
  await expectOk(
    await appClient.profiles[":profileId"].secrets[":key"].$delete({ param: { profileId, key } }),
  );
}

export function invalidateProfileSecretQueries(queryClient: QueryClient, profileId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.profileSecrets(profileId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.profileOAuthLogins(profileId) });
}

export function invalidateLlmCredentialQueries(queryClient: QueryClient): void {
  for (const queryKey of [queryKeys.secrets, queryKeys.llmStatus, queryKeys.llmModels]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}
