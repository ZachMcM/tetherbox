import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type {
  LlmProvider,
  LlmProviderStatus,
  ModelSelection,
  OnboardingState,
  ProfileId,
  SessionId,
} from "@tetherbox/core/app";
import { ArrowLeftIcon } from "lucide-react";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { Button } from "@tetherbox/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@tetherbox/ui/components/card";
import { FieldError } from "@tetherbox/ui/components/field";
import { ApiError, appClient, queryKeys, unwrapJson } from "../lib/api.ts";
import {
  appSettingsQueryOptions,
  llmModelsQueryOptions,
  llmStatusQueryOptions,
  profileDetailQueryOptions,
  secretsQueryOptions,
} from "../lib/queries.ts";
import { LlmProviderAuthPanel } from "./auth-setup/llm-provider-auth-panel.tsx";
import { findProviderApiKey, isProviderConnected } from "../lib/auth-status.ts";
import { ProfileForm } from "./profile-form.tsx";
import { ModelPicker, resolveAvailableModel } from "./model-picker.tsx";
import { ProviderIcon } from "./provider-icons.tsx";
import { CenteredSpinner } from "./centered-spinner.tsx";
import { BackButton } from "./settings/shared.tsx";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

function connectionLabel(provider: LlmProviderStatus): string {
  if (provider.hasApiKey && provider.oauthExpires !== undefined) {
    return "api-key + oauth";
  }

  return provider.hasApiKey ? "api-key" : "oauth";
}

type OnboardingCompletion =
  | { kind: "profile-saved"; profileId: ProfileId; welcomeSessionId: SessionId | null }
  | { kind: "skip"; profileId: ProfileId | null };

function OnboardingPage({
  children,
  showTelemetryNotice,
}: {
  children: ReactNode;
  showTelemetryNotice: boolean;
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background p-4">
      {children}
      {showTelemetryNotice && (
        <p className="max-w-md text-center text-xs text-muted-foreground">
          Tetherbox sends anonymous usage counts (models, turn status, and built-in starters) with
          no prompts or names. You can turn this off anytime in Settings.
        </p>
      )}
    </div>
  );
}

function isMissingProfileError(error: Error | null): boolean {
  return error instanceof ApiError && error.status === 404;
}

export function OnboardingScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeProviderId, setActiveProviderId] = useState<LlmProvider | null>(null);
  const [selectedModel, setSelectedModel] = useState<ModelSelection | null>(null);

  const llmStatusQuery = useQuery(llmStatusQueryOptions);
  const secretsQuery = useQuery(secretsQueryOptions);
  const llmModelsQuery = useQuery(llmModelsQueryOptions);
  const { data: settings } = useSuspenseQuery(appSettingsQueryOptions);

  const { onboarding } = settings;
  const showTelemetryNotice =
    settings.telemetryDisabledReason === null && settings.telemetryEnabled;
  const profileId = onboarding.step === "completed" ? null : onboarding.profileId;

  const profileQuery = useQuery({
    ...profileDetailQueryOptions(profileId ?? ""),
    enabled: profileId !== null,
  });
  const profileMissing = isMissingProfileError(profileQuery.error);

  const providers = llmStatusQuery.data?.providers ?? [];
  const secrets = secretsQuery.data?.secrets ?? [];
  const models = llmModelsQuery.data?.models ?? [];

  const configuredProviders = providers.filter(isProviderConnected);
  const activeProvider =
    activeProviderId === null
      ? undefined
      : providers.find((entry) => entry.provider === activeProviderId);

  const effectiveDefaultModel = resolveAvailableModel(models, [
    selectedModel,
    settings.defaultModel,
  ]);

  const setCachedOnboarding = (next: OnboardingState) =>
    queryClient.setQueryData(appSettingsQueryOptions.queryKey, (current) =>
      current === undefined ? current : { ...current, onboarding: next },
    );

  const stepMutation = useMutation({
    mutationFn: async (input: { onboarding: OnboardingState; defaultModel?: ModelSelection }) =>
      unwrapJson(await appClient.settings.$patch({ json: input })),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.settings });

      const previous = queryClient.getQueryData(appSettingsQueryOptions.queryKey);

      setCachedOnboarding(input.onboarding);

      return { previous };
    },
    onError: (_error, _input, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(appSettingsQueryOptions.queryKey, context.previous);
      }
    },
    onSuccess: (data) => queryClient.setQueryData(appSettingsQueryOptions.queryKey, data),
  });

  const goTo = (next: OnboardingState, defaultModel?: ModelSelection) =>
    stepMutation.mutate(
      defaultModel === undefined ? { onboarding: next } : { onboarding: next, defaultModel },
    );

  const completeMutation = useMutation({
    mutationFn: async (completion: OnboardingCompletion) => {
      if (completion.kind === "profile-saved") {
        await unwrapJson(
          await appClient.settings.$patch({
            json: { onboarding: { step: "profile", profileId: completion.profileId } },
          }),
        );
      }

      return unwrapJson(
        await appClient.settings.$patch({
          json: {
            ...(selectedModel !== null && { defaultModel: effectiveDefaultModel }),
            onboarding: { step: "completed" },
          },
        }),
      );
    },
    onSuccess: (data, completion) => {
      queryClient.setQueryData(queryKeys.settings, data);

      if (completion.kind === "profile-saved" && completion.welcomeSessionId !== null) {
        void navigate({
          to: "/sessions/$sessionId",
          params: { sessionId: completion.welcomeSessionId },
          replace: true,
        });

        return;
      }

      void navigate({
        to: "/",
        search: completion.profileId !== null ? { profile: completion.profileId } : {},
        replace: true,
      });
    },
  });

  const stepError = stepMutation.error ?? completeMutation.error;

  if (onboarding.step === "completed") {
    return null;
  }

  const skipButton = (
    <Button
      type="button"
      variant="destructive-outline"
      size="sm"
      className="mr-auto"
      disabled={completeMutation.isPending}
      onClick={() => completeMutation.mutate({ kind: "skip", profileId })}
    >
      Skip for now
    </Button>
  );

  if (onboarding.step === "profile" && profileQuery.isError && !profileMissing) {
    return (
      <OnboardingPage showTelemetryNotice={showTelemetryNotice}>
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Couldn't load your profile</CardTitle>
            <CardDescription>{profileQuery.error.message}</CardDescription>
          </CardHeader>
          <CardFooter className="justify-end border-t pt-4">
            <Button
              type="button"
              size="sm"
              disabled={profileQuery.isFetching}
              onClick={() => void profileQuery.refetch()}
            >
              Try again
            </Button>
          </CardFooter>
        </Card>
      </OnboardingPage>
    );
  }

  if (onboarding.step === "profile") {
    const existingProfile = profileMissing ? undefined : profileQuery.data?.profile;

    return (
      <OnboardingPage showTelemetryNotice={showTelemetryNotice}>
        <Card className="max-h-[90svh] w-full max-w-md px-4">
          {profileId !== null && profileQuery.isPending ? (
            <CenteredSpinner />
          ) : (
            <ProfileForm
              key={existingProfile?.id ?? "new"}
              idPrefix="onboarding-profile"
              title="3. Create your first profile"
              mode={
                existingProfile === undefined
                  ? { kind: "create" }
                  : { kind: "edit", profile: existingProfile }
              }
              secondaryAction={
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => goTo({ step: "model", profileId: existingProfile?.id ?? null })}
                  >
                    <ArrowLeftIcon className="size-3.5" />
                    <span>Back</span>
                  </Button>
                  {skipButton}
                </>
              }
              renderHeader={({ title, description }) => (
                <div className="space-y-1">
                  <CardTitle>{title}</CardTitle>
                  <CardDescription>{description}</CardDescription>
                  {stepError !== null && <FieldError>{stepError.message}</FieldError>}
                </div>
              )}
              renderFooter={(actions) => (
                <CardFooter className="-mx-4 flex-wrap justify-end gap-2">{actions}</CardFooter>
              )}
              onSaved={(savedProfileId, welcomeSessionId) => {
                setCachedOnboarding({ step: "profile", profileId: savedProfileId });
                completeMutation.mutate({
                  kind: "profile-saved",
                  profileId: savedProfileId,
                  welcomeSessionId,
                });
              }}
            />
          )}
        </Card>
      </OnboardingPage>
    );
  }

  if (onboarding.step === "model") {
    return (
      <OnboardingPage showTelemetryNotice={showTelemetryNotice}>
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>2. Choose a default model</CardTitle>
            <CardDescription>
              Used for new conversations, cron jobs, webhooks, reminders, and poll jobs. You can
              pick a different model and reasoning effort when you start a conversation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <ModelPicker
              models={models}
              value={effectiveDefaultModel}
              onChange={setSelectedModel}
              placeholder="Choose a default model…"
            />
            {stepError !== null && <FieldError>{stepError.message}</FieldError>}
          </CardContent>
          <CardFooter className="justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => goTo({ step: "providers", profileId })}
            >
              <ArrowLeftIcon className="size-3.5" />
              <span>Back</span>
            </Button>
            {skipButton}
            <Button
              type="button"
              size="sm"
              disabled={effectiveDefaultModel === null || stepMutation.isPending}
              onClick={() => {
                if (effectiveDefaultModel !== null) {
                  goTo({ step: "profile", profileId }, effectiveDefaultModel);
                }
              }}
            >
              Next: Create a profile
            </Button>
          </CardFooter>
        </Card>
      </OnboardingPage>
    );
  }

  return (
    <OnboardingPage showTelemetryNotice={showTelemetryNotice}>
      <Card className="w-full max-w-xl">
        <CardHeader>
          {activeProvider !== undefined && (
            <BackButton className="mb-3" onClick={() => setActiveProviderId(null)} />
          )}
          <CardTitle>
            {activeProvider !== undefined ? (
              <span className="inline-flex items-center gap-2">
                <LogoTile size="sm">
                  <ProviderIcon provider={activeProvider.provider} />
                </LogoTile>
                <span>Configure {activeProvider.provider}</span>
              </span>
            ) : (
              "1. Connect model providers"
            )}
          </CardTitle>
          <CardDescription>
            {activeProvider !== undefined
              ? "Credentials are stored by the daemon and injected through the LLM proxy."
              : "Connect at least one LLM provider. You can add more providers anytime in Settings."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {activeProvider !== undefined ? (
            <LlmProviderAuthPanel
              key={activeProvider.provider}
              provider={activeProvider}
              boundApiKey={findProviderApiKey(secrets, activeProvider.provider)}
            />
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Providers</span>
                <span className="text-xs text-muted-foreground">
                  {configuredProviders.length} connected
                </span>
              </div>

              {llmStatusQuery.isPending ? (
                <CenteredSpinner />
              ) : llmStatusQuery.error !== null ? (
                <FieldError>{llmStatusQuery.error.message}</FieldError>
              ) : (
                <div className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                  {providers.map((item) => {
                    const connected = isProviderConnected(item);

                    return (
                      <div
                        key={item.provider}
                        className="flex items-center justify-between gap-4 px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <LogoTile>
                            <ProviderIcon provider={item.provider} />
                          </LogoTile>
                          <div className="min-w-0">
                            <div className="text-sm font-medium">{item.provider}</div>
                            {item.oauthLabel !== undefined && (
                              <div className="text-xs text-muted-foreground">{item.oauthLabel}</div>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {connected && (
                            <StatusBadge status="success">{connectionLabel(item)}</StatusBadge>
                          )}
                          <Button
                            type="button"
                            variant={connected ? "ghost" : "outline"}
                            size="xs"
                            onClick={() => setActiveProviderId(item.provider)}
                          >
                            {connected ? "Manage" : "Configure"}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {stepError !== null && <FieldError>{stepError.message}</FieldError>}
        </CardContent>

        <CardFooter className="justify-between border-t pt-4">
          {skipButton}
          <Button
            type="button"
            size="sm"
            disabled={models.length === 0}
            onClick={() => {
              setActiveProviderId(null);
              goTo({ step: "model", profileId });
            }}
          >
            Next: Choose a default model
          </Button>
        </CardFooter>
      </Card>
    </OnboardingPage>
  );
}
