import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import type { BotId, SecretBinding, BotSummary, SecretKey } from "@tetherbox/core/app";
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

export const botsQueryOptions = queryOptions({
  queryKey: queryKeys.bots,
  queryFn: async () => unwrapJson(await appClient.bots.$get()),
});

export function useBotSummary(botId: BotId): BotSummary | undefined {
  return useQuery(botsQueryOptions).data?.bots.find((bot) => bot.id === botId);
}

export function botDetailQueryOptions(botId: string) {
  return queryOptions({
    queryKey: queryKeys.bot(botId),
    queryFn: async () => unwrapJson(await appClient.bots[":botId"].$get({ param: { botId } })),
  });
}

export const startersQueryOptions = queryOptions({
  queryKey: queryKeys.starters,
  queryFn: async () => unwrapJson(await appClient.starters.$get()),
});

export const integrationsQueryOptions = queryOptions({
  queryKey: queryKeys.integrations,
  queryFn: async () => unwrapJson(await appClient.integrations.$get()),
});

export const cliStatusQueryOptions = queryOptions({
  queryKey: queryKeys.cliStatus,
  queryFn: async () => {
    const result = await unwrapJson(await appClient.clis.status.$get());

    seedCliInstallJobs(result.clis.flatMap((entry) => entry.installJob ?? []));

    return result;
  },
});

export const sessionsQueryOptions = queryOptions({
  queryKey: queryKeys.sessions,
  queryFn: async () => unwrapJson(await appClient.sessions.$get({ query: {} })),
});

export const activeSessionsQueryOptions = queryOptions({
  ...sessionsQueryOptions,
  select: (data) => data.sessions.filter((session) => session.archivedAt === null),
});

export function sessionSearchQueryOptions(query: string) {
  return queryOptions({
    queryKey: queryKeys.sessionSearch(query),
    queryFn: async () => unwrapJson(await appClient.sessions.search.$get({ query: { q: query } })),
  });
}

export const secretsQueryOptions = queryOptions({
  queryKey: queryKeys.secrets,
  queryFn: async () => unwrapJson(await appClient.secrets.$get()),
});

export const unusedSecretsQueryOptions = queryOptions({
  queryKey: queryKeys.unusedSecrets,
  queryFn: async () => unwrapJson(await appClient.secrets.unused.$get()),
});

export const llmStatusQueryOptions = queryOptions({
  queryKey: queryKeys.llmStatus,
  queryFn: async () => unwrapJson(await appClient.llm.status.$get()),
});

export const llmModelsQueryOptions = queryOptions({
  queryKey: queryKeys.llmModels,
  queryFn: async () => unwrapJson(await appClient.llm.models.$get()),
});

export const oauthLoginsQueryOptions = queryOptions({
  queryKey: queryKeys.oauthLogins,
  queryFn: async () => unwrapJson(await appClient.oauth.logins.$get()),
});

export async function installStarter(input: { starterId: string; config: Record<string, string> }) {
  return unwrapJson(
    await appClient.integrations.starters[":starterId"].$post({
      param: { starterId: input.starterId },
      json: { config: input.config },
    }),
  );
}

export async function putSecret(input: { key: string; value: string; binding: SecretBinding }) {
  await unwrapJson(
    await appClient.secrets[":key"].$put({
      param: { key: input.key },
      json: { value: input.value, binding: input.binding },
    }),
  );
}

export async function deleteSecret(key: SecretKey) {
  await expectOk(await appClient.secrets[":key"].$delete({ param: { key } }));
}

export async function disconnectOAuth(key: SecretKey) {
  await expectOk(await appClient.oauth[":key"].$delete({ param: { key } }));
}

export function invalidateCredentialQueries(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.secrets });
  void queryClient.invalidateQueries({ queryKey: queryKeys.oauthLogins });
}

export function invalidateIntegrations(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.integrations });
  void queryClient.invalidateQueries({ queryKey: queryKeys.bots });
  void queryClient.invalidateQueries({ queryKey: queryKeys.cliStatus });
  void queryClient.invalidateQueries({ queryKey: queryKeys.unusedSecrets });
}

export function invalidateLlmCredentialQueries(queryClient: QueryClient): void {
  for (const queryKey of [queryKeys.secrets, queryKeys.llmStatus, queryKeys.llmModels]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

export const channelsQueryOptions = queryOptions({
  queryKey: queryKeys.channels,
  queryFn: async () => unwrapJson(await appClient.channels.$get()),
  refetchInterval: 10_000,
});
