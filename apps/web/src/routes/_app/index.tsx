import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import type { ModelSelection } from "@tetherbox/core/app";
import { MessageSquarePlusIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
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
import {
  addNewSessionDraftAttachments,
  deleteNewSessionDraft,
  hasDraftContent,
  removeNewSessionDraftAttachments,
  setDraftSubmitting,
  updateNewSessionDraftMeta,
  upsertNewSessionDraft,
  useDrafts,
  type DraftAttachment,
} from "../../lib/drafts.ts";
import { usePreferences } from "../../lib/preferences.ts";
import {
  appSettingsQueryOptions,
  llmModelsQueryOptions,
  profilesQueryOptions,
} from "../../lib/queries.ts";

interface HomeSearch {
  profile?: string;
  prompt?: string;
  draft?: string;
}

const EMPTY_ATTACHMENTS: readonly DraftAttachment[] = [];

function HomeView({
  draftId,
  requestedDraft,
  requestedProfile,
  requestedPrompt,
  onResetSlot,
}: {
  draftId: string;
  requestedDraft: string | undefined;
  requestedProfile: string | undefined;
  requestedPrompt: string | undefined;
  onResetSlot: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { preferences } = usePreferences();
  const drafts = useDrafts();

  const profileNav = useProfileNavigation();
  const openSettings = useOpenSettings();
  const editorRef = useRef<ComposerEditorHandle>(null);
  const mountedRef = useRef(true);
  const submittingLocallyRef = useRef(false);

  const activeDraft = drafts.newSessions.get(draftId);
  const draftAttachments = activeDraft?.attachments ?? EMPTY_ATTACHMENTS;
  const isSubmittingDraft = drafts.submittingNewDrafts.has(draftId);
  const prevSubmittingRef = useRef(isSubmittingDraft);

  const [text, setText] = useState(() => activeDraft?.text ?? "");
  const [chosenModel, setChosenModel] = useState<ModelSelection | null>(
    () => activeDraft?.model ?? null,
  );

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (
      !submittingLocallyRef.current &&
      prevSubmittingRef.current &&
      !isSubmittingDraft &&
      activeDraft === undefined
    ) {
      if (requestedDraft === undefined) {
        onResetSlot();
      }

      void navigate({
        to: "/",
        search: (prev) => (prev.profile !== undefined ? { profile: prev.profile } : {}),
        replace: true,
      });
    }

    prevSubmittingRef.current = isSubmittingDraft;
  }, [activeDraft, isSubmittingDraft, navigate, onResetSlot, requestedDraft]);

  const profilesQuery = useQuery(profilesQueryOptions);
  const settingsQuery = useQuery(appSettingsQueryOptions);
  const modelsQuery = useQuery(llmModelsQueryOptions);

  const profiles = profilesQuery.data?.profiles ?? [];
  const models = modelsQuery.data?.models ?? [];

  const activeProfile =
    profiles.find((profile) => profile.id === (requestedProfile ?? activeDraft?.profileId)) ??
    profiles[0];
  const activeProfileId = activeProfile?.id;

  const syncDraftInUrl = () => {
    if (requestedDraft !== draftId) {
      void navigate({
        to: "/",
        search: (prev) => ({ ...prev, draft: draftId }),
        replace: true,
      });
    }
  };

  useEffect(() => {
    if (
      activeDraft !== undefined &&
      activeDraft.profileId === null &&
      activeProfileId !== undefined
    ) {
      updateNewSessionDraftMeta(draftId, { profileId: activeProfileId });
    }
  }, [activeDraft, activeProfileId, draftId]);

  useEffect(() => {
    if (requestedPrompt === undefined || profilesQuery.isPending || activeProfile === undefined) {
      return;
    }

    setText(requestedPrompt);
    upsertNewSessionDraft({
      draftId,
      text: requestedPrompt,
      profileId: activeProfile.id,
      model: null,
    });
    requestAnimationFrame(() => editorRef.current?.focus());
    void navigate({
      to: "/",
      search: (prev) => ({
        ...(prev.profile !== undefined ? { profile: prev.profile } : {}),
        draft: draftId,
      }),
      replace: true,
    });
  }, [activeProfile, draftId, navigate, profilesQuery.isPending, requestedPrompt]);

  const activeModel = resolveAvailableModel(models, [
    chosenModel,
    activeProfile?.model,
    settingsQuery.data?.defaultModel,
  ]);

  const startConversationMutation = useMutation({
    mutationFn: async ({
      targetDraftId,
      profileId,
      promptText,
      files,
      model,
    }: {
      targetDraftId: string;
      profileId: string;
      promptText: string;
      files: File[];
      model: ModelSelection;
    }) => {
      setDraftSubmitting({ kind: "new", draftId: targetDraftId }, true);

      try {
        const { session } = await unwrapJson(
          await appClient.profiles[":profileId"].sessions.$post({
            param: { profileId },
            json: files.length === 0 ? { prompt: promptText, model } : { model },
          }),
        );

        if (files.length > 0) {
          try {
            const uploaded = await uploadSessionAttachments(session.id, files);

            await unwrapJson(
              await appClient.sessions[":sessionId"].messages.$post({
                param: { sessionId: session.id },
                json: {
                  text: promptText,
                  attachmentIds: uploaded.map((attachment) => attachment.id),
                  model,
                },
              }),
            );
          } catch (error) {
            await appClient.sessions[":sessionId"]
              .$delete({ param: { sessionId: session.id } })
              .catch(() => undefined);
            throw error;
          }
        }

        deleteNewSessionDraft(targetDraftId);

        return session;
      } finally {
        setDraftSubmitting({ kind: "new", draftId: targetDraftId }, false);
      }
    },
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });

      if (mountedRef.current) {
        void navigate({ to: "/sessions/$sessionId", params: { sessionId: session.id } });
      }
    },
    onError: () => {
      submittingLocallyRef.current = false;
    },
  });

  const isPending = startConversationMutation.isPending || isSubmittingDraft;
  const attachments = useComposerAttachments(
    {
      kind: "external",
      attachments: draftAttachments,
      onAdd: (added) => {
        addNewSessionDraftAttachments(draftId, added, {
          profileId: activeProfileId ?? null,
          model: chosenModel,
        });
        syncDraftInUrl();
      },
      onRemove: (ids) => removeNewSessionDraftAttachments(draftId, ids),
    },
    isPending,
  );

  const updateDraftText = (next: string) => {
    setText(next);

    const kept = upsertNewSessionDraft({
      draftId,
      text: next,
      profileId: activeProfileId ?? null,
      model: chosenModel,
    });

    if (kept) {
      syncDraftInUrl();
    }
  };

  const dictation = useComposerDictation({
    value: text,
    onChange: updateDraftText,
    disabled: isPending,
  });

  const trimmedText = text.trim();
  const hasContent = hasDraftContent({ text, attachments: draftAttachments });
  const showDraftControls = !profilesQuery.isPending && activeProfile !== undefined && hasContent;
  const canSend = !isPending && activeProfileId !== undefined && activeModel !== null && hasContent;
  const displayedError =
    startConversationMutation.error?.message ?? attachments.error ?? dictation.error;

  const discardCurrentDraft = () => {
    if (isPending) {
      return;
    }

    dictation.abort();
    deleteNewSessionDraft(draftId);

    if (requestedDraft === undefined) {
      onResetSlot();
    }

    void navigate({
      to: "/",
      search: (prev) => (prev.profile !== undefined ? { profile: prev.profile } : {}),
      replace: true,
    });
  };

  const submit = () => {
    const submitted = attachments.attachments;

    if (!canSend || activeProfileId === undefined || activeModel === null) {
      return;
    }

    dictation.abort();
    submittingLocallyRef.current = true;
    startConversationMutation.mutate({
      targetDraftId: draftId,
      profileId: activeProfileId,
      promptText: trimmedText,
      files: submitted.map((attachment) => attachment.file),
      model: activeModel,
    });
  };

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
        <div className="flex min-w-0 items-center gap-2">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-2 data-vertical:h-4 data-vertical:self-center"
          />
          <span className="text-sm font-medium text-muted-foreground">New conversation</span>
          {showDraftControls && <Badge variant="secondary">Draft</Badge>}
        </div>
        {showDraftControls && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isPending}
            onClick={discardCurrentDraft}
          >
            <Trash2Icon data-icon="inline-start" />
            <span>Discard</span>
          </Button>
        )}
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
              <AttachmentList
                attachments={attachments.attachments}
                onRemove={attachments.remove}
                disabled={isPending}
              />
              <ComposerEditor
                ref={editorRef}
                value={text}
                onChange={(markdown) => {
                  dictation.abort();
                  updateDraftText(markdown);
                }}
                placeholder={`Ask ${activeProfile.name} anything...`}
                disabled={isPending}
                sendShortcut={preferences.sendShortcut}
                className="min-h-20"
                onSubmit={submit}
                onFiles={attachments.add}
              />
              <PromptInputFooter>
                <PromptInputTools>
                  <AttachmentButton onFiles={attachments.add} disabled={isPending} />
                  <ProfileSelect
                    profiles={profiles}
                    value={activeProfile.id}
                    onChange={(nextId) => {
                      const nextProfile = profiles.find((profile) => profile.id === nextId);

                      if (nextProfile !== undefined) {
                        updateNewSessionDraftMeta(draftId, { profileId: nextProfile.id });
                      }

                      void navigate({
                        to: "/",
                        search: (prev) => ({ ...prev, profile: nextId }),
                        replace: true,
                      });
                    }}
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
                    onChange={(nextModel) => {
                      setChosenModel(nextModel);
                      updateNewSessionDraftMeta(draftId, { model: nextModel });
                    }}
                    onConfigureProviders={() => openSettings("providers")}
                  />
                  <DictationButton
                    supported={dictation.supported}
                    listening={dictation.listening}
                    disabled={isPending}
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

function HomePage() {
  const requestedProfile = Route.useSearch({ select: (search) => search.profile });
  const requestedPrompt = Route.useSearch({ select: (search) => search.prompt });
  const requestedDraft = Route.useSearch({ select: (search) => search.draft });
  const [slot, setSlot] = useState(() => ({
    draftId: requestedDraft ?? crypto.randomUUID(),
    prevRequestedDraft: requestedDraft,
  }));

  if (requestedDraft !== slot.prevRequestedDraft) {
    setSlot({
      draftId:
        requestedDraft === slot.draftId ? slot.draftId : (requestedDraft ?? crypto.randomUUID()),
      prevRequestedDraft: requestedDraft,
    });
  }

  return (
    <HomeView
      key={slot.draftId}
      draftId={slot.draftId}
      requestedDraft={requestedDraft}
      requestedProfile={requestedProfile}
      requestedPrompt={requestedPrompt}
      onResetSlot={() =>
        setSlot({
          draftId: crypto.randomUUID(),
          prevRequestedDraft: requestedDraft,
        })
      }
    />
  );
}

export const Route = createFileRoute("/_app/")({
  validateSearch: (search: Record<string, unknown>): HomeSearch => ({
    ...(typeof search.profile === "string" && search.profile !== ""
      ? { profile: search.profile }
      : {}),
    ...(typeof search.prompt === "string" && search.prompt.trim() !== ""
      ? { prompt: search.prompt }
      : {}),
    ...(typeof search.draft === "string" && search.draft !== "" && search.draft !== "__proto__"
      ? { draft: search.draft }
      : {}),
  }),
  component: HomePage,
});
