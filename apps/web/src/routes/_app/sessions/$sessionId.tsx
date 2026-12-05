import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  isQuestionnaireResponse,
  type AttachmentId,
  type ModelSelection,
  type SessionLeaf,
} from "@tetherbox/core/app";
import { LayersIcon } from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@tetherbox/ui/components/resizable";
import { Separator } from "@tetherbox/ui/components/separator";
import { SidebarTrigger } from "@tetherbox/ui/components/sidebar";
import { toast } from "@tetherbox/ui/components/toast";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { ArtifactPanel } from "../../../components/artifact-panel.tsx";
import { resolveAvailableModel } from "../../../components/model-picker.tsx";
import type { ComposerEditorHandle } from "../../../components/composer-editor.tsx";
import {
  findPendingQuestionnaire,
  type PendingQuestionnaire,
} from "../../../components/question-tray.tsx";
import {
  SessionComposer,
  type ComposerQuestionState,
} from "../../../components/session-composer.tsx";
import {
  SessionTranscript,
  type UserMessageTarget,
} from "../../../components/session-transcript.tsx";
import { useOpenSettings } from "../../../components/settings/use-open-settings.ts";
import { appClient, queryKeys, unwrapJson, uploadSessionAttachments } from "../../../lib/api.ts";
import { extractPanelArtifacts } from "../../../lib/artifacts.ts";
import { usePendingElicitations } from "../../../lib/live/elicitation-store.ts";
import { useLiveTurn } from "../../../lib/live/turn-store.ts";
import {
  appSettingsQueryOptions,
  llmModelsQueryOptions,
  botsQueryOptions,
} from "../../../lib/queries.ts";
import { buildDisplayItems, leafBefore } from "../../../lib/transcript.ts";

type QuestionTrayState = {
  kind: "dismissed" | "submitted";
  toolCallId: string;
};

function resolveComposerQuestion(
  pending: PendingQuestionnaire | undefined,
  trayState: QuestionTrayState | null,
  setTrayState: (next: QuestionTrayState | null) => void,
): ComposerQuestionState | null {
  if (pending === undefined) {
    return null;
  }

  if (trayState?.toolCallId === pending.toolCallId) {
    if (trayState.kind === "dismissed") {
      return { kind: "dismissed", onReopen: () => setTrayState(null) };
    }

    return null;
  }

  return {
    kind: "open",
    toolCallId: pending.toolCallId,
    args: pending.args,
    onDismiss: () => setTrayState({ kind: "dismissed", toolCallId: pending.toolCallId }),
  };
}

function SessionView({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const openSettings = useOpenSettings();
  const liveTurn = useLiveTurn(sessionId);
  const pendingElicitations = usePendingElicitations(sessionId);
  const [openArtifactId, setOpenArtifactId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editingMessage, setEditingMessage] = useState<UserMessageTarget | null>(null);
  const [questionTrayState, setQuestionTrayState] = useState<QuestionTrayState | null>(null);
  const composerRef = useRef<ComposerEditorHandle>(null);
  const seenArtifactIds = useRef<Set<string> | null>(null);

  const sessionQuery = useQuery({
    queryKey: queryKeys.session(sessionId),
    queryFn: async () =>
      unwrapJson(await appClient.sessions[":sessionId"].$get({ param: { sessionId } })),
  });
  const botsQuery = useQuery(botsQueryOptions);
  const settingsQuery = useQuery(appSettingsQueryOptions);
  const modelsQuery = useQuery(llmModelsQueryOptions);

  const markReadMutation = useMutation({
    mutationFn: async (id: string) =>
      unwrapJson(
        await appClient.sessions[":sessionId"].$patch({
          param: { sessionId: id },
          json: { markRead: true },
        }),
      ),
  });

  const updateModelMutation = useMutation({
    mutationFn: async (model: ModelSelection) =>
      unwrapJson(
        await appClient.sessions[":sessionId"].$patch({
          param: { sessionId },
          json: { model },
        }),
      ),
    onSuccess: async ({ session: updated }) => {
      const queryKey = queryKeys.session(sessionId);

      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, (previous: typeof sessionQuery.data) =>
        previous === undefined
          ? previous
          : { ...previous, session: { ...previous.session, model: updated.model } },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions, exact: true });
    },
    onError: (error) => {
      toast.add({
        type: "error",
        title: "Could not update the session model",
        description: error.message,
      });
    },
  });

  const sendMutation = useMutation({
    mutationFn: async ({
      files = [],
      attachmentIds = [],
      ...json
    }: {
      text: string;
      model: ModelSelection;
      leaf?: SessionLeaf;
      dedupeKey?: string;
      files?: File[];
      attachmentIds?: AttachmentId[];
    }) => {
      const uploaded = files.length > 0 ? await uploadSessionAttachments(sessionId, files) : [];

      return unwrapJson(
        await appClient.sessions[":sessionId"].messages.$post({
          param: { sessionId },
          json: {
            ...json,
            attachmentIds: [...attachmentIds, ...uploaded.map((attachment) => attachment.id)],
          },
        }),
      );
    },
  });

  const rewindMutation = useMutation({
    mutationFn: async (leaf: SessionLeaf) =>
      unwrapJson(
        await appClient.sessions[":sessionId"].rewind.$post({
          param: { sessionId },
          json: { leaf },
        }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.session(sessionId), (previous: typeof sessionQuery.data) =>
        previous === undefined ? previous : { ...previous, session: data.session },
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    },
  });

  const abortMutation = useMutation({
    mutationFn: async () =>
      unwrapJson(await appClient.sessions[":sessionId"].abort.$post({ param: { sessionId } })),
  });

  const session = sessionQuery.data?.session;

  useEffect(() => {
    if (session?.unreadAlert) {
      markReadMutation.mutate(session.id);
    }
  }, [session?.id, session?.unreadAlert]);

  const running = session?.status === "running" || liveTurn !== undefined;

  useEffect(() => {
    if (running) {
      setEditingMessage(null);
    }
  }, [running]);

  const items = useMemo(
    () =>
      buildDisplayItems(
        sessionQuery.data?.entries ?? [],
        liveTurn,
        liveTurn !== undefined ? liveTurn.leaf : (session?.leaf ?? null),
        sessionId,
      ),
    [sessionQuery.data?.entries, liveTurn, session?.leaf, sessionId],
  );
  const artifacts = useMemo(() => extractPanelArtifacts(items), [items]);
  const pendingQuestionnaire = useMemo(
    () => findPendingQuestionnaire(items, running),
    [items, running],
  );
  const pendingQuestion = resolveComposerQuestion(
    pendingQuestionnaire,
    questionTrayState,
    setQuestionTrayState,
  );

  const sessionLoaded = sessionQuery.data !== undefined;

  useEffect(() => {
    if (!sessionLoaded) {
      return;
    }

    if (seenArtifactIds.current === null) {
      seenArtifactIds.current = new Set(artifacts.map((entry) => entry.id));

      return;
    }

    let newestArtifactId: string | undefined;

    for (const artifact of artifacts) {
      if (!seenArtifactIds.current.has(artifact.id)) {
        seenArtifactIds.current.add(artifact.id);
        newestArtifactId = artifact.id;
      }
    }

    if (newestArtifactId !== undefined) {
      setOpenArtifactId(newestArtifactId);
    }
  }, [artifacts, sessionLoaded]);

  if (sessionQuery.isPending) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }

  if (sessionQuery.error !== null || session === undefined) {
    return (
      <div className="flex flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-2 px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-2 data-vertical:h-4 data-vertical:self-center"
          />
          <span className="text-sm font-medium">Session unavailable</span>
        </header>
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          {sessionQuery.error?.message ?? "Session not found."}
        </div>
      </div>
    );
  }

  const bot = botsQuery.data?.bots.find((entry) => entry.id === session.botId);
  const models = modelsQuery.data?.models ?? [];
  const activeModel = resolveAvailableModel(models, [
    session.model,
    bot?.model,
    settingsQuery.data?.defaultModel,
  ]);

  const canEditMessages = !running;
  const busy = sendMutation.isPending || rewindMutation.isPending || updateModelMutation.isPending;
  const composerError =
    sendMutation.error?.message ??
    rewindMutation.error?.message ??
    abortMutation.error?.message ??
    null;

  const activeArtifact =
    openArtifactId !== null ? artifacts.find((entry) => entry.id === openArtifactId) : undefined;
  const latestArtifact = artifacts[artifacts.length - 1];

  const chatPane = (
    <div className="flex min-h-0 flex-1 flex-col">
      <SessionTranscript
        session={session}
        items={items}
        activeArtifactId={activeArtifact?.id ?? null}
        onToggleArtifact={(artifactId) =>
          setOpenArtifactId((current) => (current === artifactId ? null : artifactId))
        }
        canEditMessages={canEditMessages}
        canSubmitCardReply={activeModel !== null}
        busy={busy}
        onCardSubmit={async (message, options) => {
          if (activeModel === null) {
            throw new Error("Select a model before replying.");
          }

          await sendMutation.mutateAsync({
            text: message,
            model: activeModel,
            ...(options?.dedupeKey !== undefined ? { dedupeKey: options.dedupeKey } : {}),
          });
        }}
        onUndoMessage={(item) => {
          const targetLeaf = leafBefore(item.parentId);

          setEditingMessage(null);
          rewindMutation.mutate(targetLeaf, {
            onSuccess: () => {
              if (isQuestionnaireResponse(item.text)) {
                setQuestionTrayState(null);
                setDraft("");
              } else {
                const rewoundItems = buildDisplayItems(
                  sessionQuery.data?.entries ?? [],
                  undefined,
                  targetLeaf,
                  sessionId,
                );
                const rewoundPending = findPendingQuestionnaire(rewoundItems, false);

                setQuestionTrayState(
                  rewoundPending === undefined
                    ? null
                    : { kind: "dismissed", toolCallId: rewoundPending.toolCallId },
                );
                setDraft(item.text);
              }

              requestAnimationFrame(() => composerRef.current?.focus());
            },
          });
        }}
        onEditMessage={(item) => {
          setEditingMessage(item);
          setDraft(item.text);
          requestAnimationFrame(() => composerRef.current?.focus());
        }}
      />

      <SessionComposer
        value={draft}
        onValueChange={setDraft}
        editorRef={composerRef}
        running={running}
        disabled={busy}
        aborting={abortMutation.isPending}
        error={composerError}
        models={models}
        model={activeModel}
        onModelChange={(model) => updateModelMutation.mutate(model)}
        onConfigureProviders={() => openSettings("providers")}
        editing={
          editingMessage === null
            ? null
            : {
                keptAttachmentCount: editingMessage.attachments.length,
                onCancel: () => {
                  setEditingMessage(null);
                  setDraft("");
                },
              }
        }
        pendingQuestion={pendingQuestion}
        pendingElicitation={
          pendingElicitations[0] !== undefined
            ? {
                sessionId,
                elicitation: pendingElicitations[0],
                pendingCount: pendingElicitations.length,
              }
            : null
        }
        onSend={async ({ text, files }) => {
          if (activeModel === null) {
            return;
          }

          await sendMutation.mutateAsync({
            text,
            files,
            model: activeModel,
            ...(editingMessage !== null && {
              leaf: leafBefore(editingMessage.parentId),
              attachmentIds: editingMessage.attachments.map((attachment) => attachment.id),
            }),
          });
          setEditingMessage(null);
          if (pendingQuestionnaire !== undefined) {
            setQuestionTrayState({
              kind: "submitted",
              toolCallId: pendingQuestionnaire.toolCallId,
            });
          }
        }}
        onAbort={() => abortMutation.mutate()}
      />
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header
        className={`flex h-16 shrink-0 items-center justify-between gap-3 px-4 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 ${
          activeArtifact !== undefined ? "border-b border-border" : ""
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-2 data-vertical:h-4 data-vertical:self-center"
          />
          <div className="flex shrink-0 items-center gap-2 text-sm font-medium">
            {bot !== undefined && <Buddy {...bot.buddy} size={20} animated={false} />}
            <span>{bot?.name ?? session.botId}</span>
          </div>
          <h1 className="truncate text-sm text-muted-foreground">{session.title}</h1>
          {session.triggerKind !== "user" && (
            <Badge variant="outline" className="shrink-0">
              {session.triggerKind}
            </Badge>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {artifacts.length > 0 && (
            <Button
              variant={activeArtifact !== undefined ? "secondary" : "outline"}
              size="sm"
              onClick={() => {
                if (activeArtifact !== undefined) {
                  setOpenArtifactId(null);
                } else if (latestArtifact !== undefined) {
                  setOpenArtifactId(latestArtifact.id);
                }
              }}
            >
              <LayersIcon />
              {activeArtifact !== undefined ? "Hide artifacts" : `Artifacts (${artifacts.length})`}
            </Button>
          )}
        </div>
      </header>

      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel id="chat" minSize="30%" className="flex min-h-0 flex-col">
          {chatPane}
        </ResizablePanel>
        {activeArtifact !== undefined && (
          <>
            <ResizableHandle withHandle />
            <ResizablePanel
              id="artifact"
              defaultSize="45%"
              minSize="25%"
              className="flex min-h-0 flex-col"
            >
              <ArtifactPanel
                sessionId={session.id}
                artifacts={artifacts}
                activeArtifact={activeArtifact}
                onSelect={setOpenArtifactId}
                onClose={() => setOpenArtifactId(null)}
              />
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </div>
  );
}

function SessionPage() {
  const { sessionId } = Route.useParams();

  return <SessionView key={sessionId} sessionId={sessionId} />;
}

export const Route = createFileRoute("/_app/sessions/$sessionId")({
  component: SessionPage,
});
