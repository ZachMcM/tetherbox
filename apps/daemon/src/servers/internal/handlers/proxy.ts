import type { ProxyHandlers } from "@tetherbox/core";
import type { LlmOAuth } from "../../../credentials/llm-oauth.ts";
import type { OAuthStore } from "../../../credentials/oauth-store.ts";
import { enabledSecretKeys } from "../../../credentials/owned-keys.ts";
import type { SecretStore } from "../../../credentials/secret-store.ts";
import type { IntegrationRegistry } from "../../../bots/integrations.ts";
import { proxyLlm } from "../../../proxy/llm-proxy.ts";
import { proxyWithSecret } from "../../../proxy/secret-proxy.ts";
import type { TurnRunner } from "../../../sessions/turns.ts";

export function createProxyHandlers({
  secrets,
  oauth,
  llmOAuth,
  turns,
  integrations,
}: {
  secrets: SecretStore;
  oauth: OAuthStore;
  llmOAuth: LlmOAuth;
  turns: TurnRunner;
  integrations: IntegrationRegistry;
}): ProxyHandlers {
  return {
    withSecret: (run, request) =>
      proxyWithSecret(
        { secrets, oauth, declaredKeys: enabledSecretKeys(integrations, run.botId) },
        request,
      ),
    llm(run, provider, request) {
      const model = turns.resolveRunModel(run.runId);
      const isRunProvider = model?.provider === provider;
      const authKind = isRunProvider ? model.auth : "api-key";

      return proxyLlm(
        { secrets, oauth: llmOAuth },
        {
          provider,
          authKind,
          request,
          ...(isRunProvider
            ? {
                onFailure: (failure) => turns.recordLlmProxyFailure(run.runId, failure),
                onSuccess: () => turns.clearLlmProxyFailure(run.runId),
              }
            : {}),
        },
      );
    },
  };
}
