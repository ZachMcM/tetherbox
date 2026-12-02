import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LlmProvider, ModelSelection } from "@tetherbox/core/app";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import { Card, CardContent } from "@tetherbox/ui/components/card";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { appClient, queryKeys, unwrapJson } from "../../lib/api.ts";
import {
  appSettingsQueryOptions,
  llmModelsQueryOptions,
  llmStatusQueryOptions,
  secretsQueryOptions,
} from "../../lib/queries.ts";
import { LlmProviderAuthPanel } from "../auth-setup/llm-provider-auth-panel.tsx";
import { findProviderApiKey, isProviderConnected } from "../../lib/auth-status.ts";
import { ModelPicker } from "../model-picker.tsx";
import { ProviderIcon } from "../provider-icons.tsx";
import { SectionHeader, SettingGroup, SettingRow } from "./shared.tsx";
import { CenteredSpinner } from "../centered-spinner.tsx";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

export function ProvidersSection() {
  const queryClient = useQueryClient();
  const [activeProviderId, setActiveProviderId] = useState<LlmProvider | null>(null);
  const llmQuery = useQuery(llmStatusQueryOptions);
  const secretsQuery = useQuery(secretsQueryOptions);
  const settingsQuery = useQuery(appSettingsQueryOptions);
  const modelsQuery = useQuery(llmModelsQueryOptions);

  const defaultModelMutation = useMutation({
    mutationFn: async (defaultModel: ModelSelection) =>
      unwrapJson(await appClient.settings.$patch({ json: { defaultModel } })),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.settings, data);
    },
  });
  const saveDefaultModel = (model: ModelSelection) => defaultModelMutation.mutate(model);

  const providers = llmQuery.data?.providers ?? [];
  const secrets = secretsQuery.data?.secrets ?? [];
  const models = modelsQuery.data?.models ?? [];
  const defaultModel = settingsQuery.data?.defaultModel ?? null;

  const activeProvider =
    activeProviderId === null
      ? undefined
      : providers.find((entry) => entry.provider === activeProviderId);

  if (activeProvider !== undefined) {
    return (
      <div className="space-y-6">
        <SectionHeader
          onBack={() => setActiveProviderId(null)}
          title={
            <span className="inline-flex items-center gap-2.5">
              <LogoTile>
                <ProviderIcon provider={activeProvider.provider} />
              </LogoTile>
              <span>Configure {activeProvider.provider}</span>
            </span>
          }
          description="Credentials are stored by the daemon and injected through the LLM proxy."
        />
        <Card>
          <CardContent>
            <LlmProviderAuthPanel
              key={activeProvider.provider}
              provider={activeProvider}
              boundApiKey={findProviderApiKey(secrets, activeProvider.provider)}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  let content = (
    <>
      {providers.map((item) => {
        const boundKey = findProviderApiKey(secrets, item.provider);
        const descriptionParts: string[] = [];

        if (boundKey !== undefined) {
          descriptionParts.push(boundKey);
        }

        if (item.oauthExpires !== undefined) {
          descriptionParts.push(`${item.oauthLabel ?? "OAuth"} · expires ${item.oauthExpires}`);
        } else if (item.oauthLabel !== undefined && !item.hasApiKey) {
          descriptionParts.push(item.oauthLabel);
        }

        return (
          <SettingRow
            key={item.provider}
            leading={
              <LogoTile>
                <ProviderIcon provider={item.provider} />
              </LogoTile>
            }
            title={item.provider}
            description={descriptionParts.length > 0 ? descriptionParts.join(" · ") : undefined}
            control={
              <div className="flex items-center gap-2">
                {item.hasApiKey && <Badge variant="attribute">API key</Badge>}
                {item.oauthExpires !== undefined && <Badge variant="attribute">OAuth</Badge>}
                <Button
                  variant={isProviderConnected(item) ? "ghost" : "outline"}
                  size="xs"
                  onClick={() => setActiveProviderId(item.provider)}
                >
                  {isProviderConnected(item) ? "Manage" : "Configure"}
                </Button>
              </div>
            }
          />
        );
      })}
    </>
  );

  if (llmQuery.isPending) {
    content = <CenteredSpinner />;
  } else if (llmQuery.error !== null) {
    content = <div className="px-4 py-4 text-xs text-destructive">{llmQuery.error.message}</div>;
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Models & Providers"
        description="Connect LLM providers and choose the default model for new conversations and background runs."
      />

      <SettingGroup title="Defaults">
        <SettingRow
          title="Default model"
          description="Used for new conversations, cron jobs, webhooks, reminders, and poll jobs unless overridden in the composer."
          control={
            modelsQuery.isPending || settingsQuery.isPending ? (
              <Spinner className="size-4 text-muted-foreground" />
            ) : (
              <div className="w-48 sm:w-64">
                <ModelPicker
                  models={models}
                  value={defaultModel}
                  disabled={defaultModelMutation.isPending}
                  onChange={saveDefaultModel}
                  align="end"
                  placeholder="Choose default model…"
                />
              </div>
            )
          }
        />
      </SettingGroup>
      {defaultModelMutation.error !== null && (
        <FieldError>{defaultModelMutation.error.message}</FieldError>
      )}

      <SettingGroup title="Providers">{content}</SettingGroup>
    </div>
  );
}
