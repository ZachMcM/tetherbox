import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import type { ModelSelection } from "@tetherbox/core/app";
import { MessageSquarePlusIcon, PlusIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import {
  PromptInput,
  PromptInputActions,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTools,
} from "@tetherbox/ui/components/prompt-input";
import { Separator } from "@tetherbox/ui/components/separator";
import { SidebarTrigger } from "@tetherbox/ui/components/sidebar";
import {
  AttachmentButton,
  AttachmentList,
  useComposerAttachments,
} from "../../components/composer-attachments.tsx";
import { ComposerEditor, type ComposerEditorHandle } from "../../components/composer-editor.tsx";
import { DictationButton, useComposerDictation } from "../../components/composer-dictation.tsx";
import { ModelPicker, resolveAvailableModel } from "../../components/model-picker.tsx";
import { useProfileNavigation } from "../../components/profile-manager/use-profile-navigation.ts";
import { useOpenSettings } from "../../components/settings/use-open-settings.ts";
import { ProfileSelect } from "../../components/profile-select.tsx";
import { appClient, queryKeys, unwrapJson, uploadSessionAttachments } from "../../lib/api.ts";
import { usePreferences } from "../../lib/preferences.ts";
import {
  appSettingsQueryOptions,
  llmModelsQueryOptions,
  profilesQueryOptions,
} from "../../lib/queries.ts";

interface HomeSearch {
  profile?: string;
  prompt?: string;
}

function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const requestedProfile = Route.useSearch({ select: (search) => search.profile });
  const requestedPrompt = Route.useSearch({ select: (search) => search.prompt });
  const { preferences } = usePreferences();

  const profileNav = useProfileNavigation();
  const openSettings = useOpenSettings();
  const editorRef = useRef<ComposerEditorHandle>(null);
  const focusOnReadyRef = useRef(false);
  const [draft, setDraft] = useState(requestedPrompt ?? "");
  const [chosenModel, setChosenModel] = useState<ModelSelection | null>(null);
  const attachments = useComposerAttachments();

  const profilesQuery = useQuery(profilesQueryOptions);
  const settingsQuery = useQuery(appSettingsQueryOptions);
  const modelsQuery = useQuery(llmModelsQueryOptions);

  const profiles = profilesQuery.data?.profiles ?? [];
  const models = modelsQuery.data?.models ?? [];

  const activeProfile = profiles.find((profile) => profile.id === requestedProfile) ?? profiles[0];
  const activeProfileId = activeProfile?.id;

  useEffect(() => {
    if (requestedPrompt === undefined) {
      return;
    }

    setDraft(requestedPrompt);
    focusOnReadyRef.current = true;
    void navigate({
      to: "/",
      search: (prev) => (prev.profile !== undefined ? { profile: prev.profile } : {}),
      replace: true,
    });
  }, [navigate, requestedPrompt]);

  useEffect(() => {
    if (!focusOnReadyRef.current || profilesQuery.isPending || activeProfile === undefined) {
      return;
    }

    focusOnReadyRef.current = false;
    editorRef.current?.focus();
  }, [activeProfile, profilesQuery.isPending]);

  const activeModel = resolveAvailableModel(models, [
    chosenModel,
    activeProfile?.model,
    settingsQuery.data?.defaultModel,
  ]);

  const startConversationMutation = useMutation({
    mutationFn: async ({
      profileId,
      text,
      files,
      model,
    }: {
      profileId: string;
      text: string;
      files: File[];
      model: ModelSelection;
    }) => {
      const { session } = await unwrapJson(
        await appClient.profiles[":profileId"].sessions.$post({
          param: { profileId },
          json: files.length === 0 ? { prompt: text, model } : { model },
        }),
      );

      if (files.length > 0) {
        try {
          const uploaded = await uploadSessionAttachments(session.id, files);

          await unwrapJson(
            await appClient.sessions[":sessionId"].messages.$post({
              param: { sessionId: session.id },
              json: { text, attachmentIds: uploaded.map((attachment) => attachment.id), model },
            }),
          );
        } catch (error) {
          await appClient.sessions[":sessionId"]
            .$delete({ param: { sessionId: session.id } })
            .catch(() => undefined);
          throw error;
        }
      }

      return session;
    },
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
      void navigate({ to: "/sessions/$sessionId", params: { sessionId: session.id } });
    },
  });

  const dictation = useComposerDictation({
    value: draft,
    onChange: setDraft,
    disabled: startConversationMutation.isPending,
  });
  const text = draft.trim();
  const canSend =
    !startConversationMutation.isPending &&
    activeProfileId !== undefined &&
    activeModel !== null &&
    (text !== "" || attachments.attachments.length > 0);
  const displayedError =
    startConversationMutation.error?.message ?? attachments.error ?? dictation.error;

  const submit = () => {
    const submitted = attachments.attachments;

    if (!canSend || activeProfileId === undefined || activeModel === null) {
      return;
    }

    dictation.abort();
    startConversationMutation.mutate(
      {
        profileId: activeProfileId,
        text,
        files: submitted.map((attachment) => attachment.file),
        model: activeModel,
      },
      {
        onSuccess: () => {
          setDraft("");
          attachments.remove(...submitted.map((attachment) => attachment.id));
        },
      },
    );
  };

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-2 px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="mr-2 data-vertical:h-4 data-vertical:self-center"
        />
        <span className="text-sm font-medium text-muted-foreground">New conversation</span>
      </header>

      <div className="flex flex-1 items-center justify-center p-6">
        {profilesQuery.isPending ? null : activeProfile === undefined ? (
          <Empty className="max-w-md">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageSquarePlusIcon />
              </EmptyMedia>
              <EmptyTitle>Create your first profile</EmptyTitle>
              <EmptyDescription>
                Profiles keep separate memory and tools for each part of your life, like work and
                side projects.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={profileNav.openCreate}>
                <PlusIcon data-icon="inline-start" />
                <span>New profile</span>
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="w-full max-w-2xl space-y-6">
            <div className="flex flex-col items-center gap-4 text-center">
              <Buddy {...activeProfile.buddy} size={56} />
              <h1 className="font-heading text-2xl font-medium tracking-tight text-balance">
                Hey, what are we working on?
              </h1>
            </div>

            <PromptInput onSubmit={submit} {...attachments.dropTarget}>
              <AttachmentList attachments={attachments.attachments} onRemove={attachments.remove} />
              <ComposerEditor
                ref={editorRef}
                value={draft}
                onChange={(markdown) => {
                  dictation.abort();
                  setDraft(markdown);
                }}
                placeholder={`Ask ${activeProfile.name} anything...`}
                disabled={startConversationMutation.isPending}
                sendShortcut={preferences.sendShortcut}
                className="min-h-20"
                onSubmit={submit}
                onFiles={attachments.add}
              />
              <PromptInputFooter>
                <PromptInputTools>
                  <AttachmentButton onFiles={attachments.add} />
                  <ProfileSelect
                    profiles={profiles}
                    value={activeProfile.id}
                    onChange={(nextId) =>
                      void navigate({
                        to: "/",
                        search: (prev) => ({ ...prev, profile: nextId }),
                        replace: true,
                      })
                    }
                    onCreateProfile={profileNav.openCreate}
                  />
                </PromptInputTools>
                <PromptInputActions>
                  <ModelPicker
                    variant="ghost"
                    side="top"
                    align="end"
                    models={models}
                    value={activeModel}
                    onChange={setChosenModel}
                    onConfigureProviders={() => openSettings("providers")}
                  />
                  <DictationButton
                    supported={dictation.supported}
                    listening={dictation.listening}
                    disabled={startConversationMutation.isPending}
                    onToggle={dictation.toggle}
                  />
                  <PromptInputSubmit disabled={!canSend} />
                </PromptInputActions>
              </PromptInputFooter>
            </PromptInput>

            {displayedError !== null && (
              <p className="px-2 text-xs text-destructive">{displayedError}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const Route = createFileRoute("/_app/")({
  validateSearch: (search: Record<string, unknown>): HomeSearch => ({
    ...(typeof search.profile === "string" && search.profile !== ""
      ? { profile: search.profile }
      : {}),
    ...(typeof search.prompt === "string" && search.prompt !== "" ? { prompt: search.prompt } : {}),
  }),
  component: HomePage,
});
