import type { Ref } from "react";
import { PencilIcon, XIcon } from "lucide-react";
import type { LlmModelOption, ModelSelection, PendingMcpElicitation } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import {
  PromptInput,
  PromptInputActions,
  PromptInputFooter,
  PromptInputStop,
  PromptInputSubmit,
  PromptInputTools,
} from "@tetherbox/ui/components/prompt-input";
import { usePreferences } from "../lib/preferences.ts";
import {
  AttachmentButton,
  AttachmentList,
  useComposerAttachments,
} from "./composer-attachments.tsx";
import { ComposerEditor, type ComposerEditorHandle } from "./composer-editor.tsx";
import { DictationButton, useComposerDictation } from "./composer-dictation.tsx";
import { McpElicitationTray } from "./mcp-elicitation-tray.tsx";
import { ModelPicker } from "./model-picker.tsx";
import { QuestionTray, useQuestionDraft, type PendingQuestionnaire } from "./question-tray.tsx";

export type ComposerQuestionState =
  | (PendingQuestionnaire & { kind: "open"; onDismiss: () => void })
  | { kind: "dismissed"; onReopen: () => void };

export function SessionComposer({
  value,
  onValueChange,
  editorRef,
  running,
  disabled,
  aborting = false,
  error = null,
  models,
  model,
  modelError,
  onModelChange,
  onConfigureProviders,
  editing = null,
  pendingQuestion = null,
  pendingElicitation = null,
  onSend,
  onAbort,
}: {
  value: string;
  onValueChange: (value: string) => void;
  editorRef?: Ref<ComposerEditorHandle>;
  running: boolean;
  disabled: boolean;
  aborting?: boolean;
  error?: string | null;
  models: readonly LlmModelOption[];
  model: ModelSelection | null;
  modelError: string | null;
  onModelChange: (model: ModelSelection) => void;
  onConfigureProviders: () => void;
  editing?: { keptAttachmentCount: number; onCancel: () => void } | null;
  pendingQuestion?: ComposerQuestionState | null;
  pendingElicitation?: {
    sessionId: string;
    elicitation: PendingMcpElicitation;
    pendingCount: number;
  } | null;
  onSend: (payload: { text: string; files: File[] }) => Promise<void>;
  onAbort: () => void;
}) {
  const { preferences } = usePreferences();
  const attachments = useComposerAttachments();
  const dictation = useComposerDictation({
    value,
    onChange: onValueChange,
    disabled,
  });

  const visibleQuestion = editing === null && !running ? pendingQuestion : null;
  const activeQuestion = visibleQuestion?.kind === "open" ? visibleQuestion : null;
  const dismissedQuestion = visibleQuestion?.kind === "dismissed" ? visibleQuestion : null;
  const questionDraft = useQuestionDraft({ activeQuestion, value, onValueChange });

  const text = value.trim();
  const canSend =
    activeQuestion !== null
      ? !disabled && model !== null && questionDraft.canAdvance
      : !disabled &&
        model !== null &&
        (text !== "" ||
          attachments.attachments.length > 0 ||
          (editing?.keptAttachmentCount ?? 0) > 0);
  const displayedError =
    questionDraft.error ?? error ?? modelError ?? attachments.error ?? dictation.error;

  const submit = async () => {
    let outgoingText = text;

    if (activeQuestion !== null) {
      if (disabled || model === null) {
        return;
      }

      dictation.abort();
      const formatted = questionDraft.advanceOrFormat();

      if (formatted === undefined) {
        return;
      }

      outgoingText = formatted;
    } else if (!canSend) {
      return;
    } else {
      dictation.abort();
    }

    const submitted = attachments.attachments;

    try {
      await onSend({ text: outgoingText, files: submitted.map((attachment) => attachment.file) });
      onValueChange("");
      questionDraft.reset();
      attachments.remove(...submitted.map((attachment) => attachment.id));
    } catch {
      return;
    }
  };

  return (
    <div className="bg-background/80 px-4 py-3 backdrop-blur-sm sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        {editing !== null && (
          <div className="mb-2 flex items-center gap-2 px-2 text-xs text-muted-foreground">
            <PencilIcon className="size-3.5" />
            <span className="flex-1">
              Editing message
              {editing.keptAttachmentCount > 0 &&
                `, keeping ${editing.keptAttachmentCount} attachment${editing.keptAttachmentCount === 1 ? "" : "s"}`}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                dictation.abort();
                editing.onCancel();
              }}
            >
              <XIcon className="size-3.5" />
              Cancel
            </Button>
          </div>
        )}
        {dismissedQuestion !== null && (
          <div className="mb-2 flex items-center gap-2 px-2 text-xs text-muted-foreground">
            <span className="flex-1">Question dismissed</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => {
                dictation.abort();
                onValueChange("");
                dismissedQuestion.onReopen();
              }}
            >
              Show
            </Button>
          </div>
        )}
        {pendingElicitation !== null && (
          <McpElicitationTray
            key={pendingElicitation.elicitation.id}
            sessionId={pendingElicitation.sessionId}
            elicitation={pendingElicitation.elicitation}
            pendingCount={pendingElicitation.pendingCount}
          />
        )}
        {pendingElicitation === null && activeQuestion !== null && (
          <QuestionTray
            key={activeQuestion.toolCallId}
            args={activeQuestion.args}
            stepIndex={questionDraft.stepIndex}
            onStepChange={(index) => {
              dictation.abort();
              questionDraft.goToStep(index);
            }}
            selectedChoices={questionDraft.currentChoices}
            onToggleChoice={questionDraft.toggleChoice}
            disabled={disabled}
            onDismiss={() => {
              dictation.abort();
              onValueChange("");
              activeQuestion.onDismiss();
            }}
          />
        )}
        <PromptInput onSubmit={() => void submit()} {...attachments.dropTarget}>
          <AttachmentList attachments={attachments.attachments} onRemove={attachments.remove} />
          <ComposerEditor
            ref={editorRef}
            value={value}
            onChange={(markdown) => {
              dictation.abort();
              questionDraft.clearError();
              onValueChange(markdown);
            }}
            placeholder={questionDraft.placeholder ?? "Reply…"}
            disabled={disabled}
            sendShortcut={preferences.sendShortcut}
            onSubmit={() => void submit()}
            onFiles={attachments.add}
          />
          <PromptInputFooter>
            <PromptInputTools>
              <AttachmentButton onFiles={attachments.add} />
            </PromptInputTools>
            <PromptInputActions>
              <ModelPicker
                variant="ghost"
                side="top"
                align="end"
                models={models}
                value={model}
                error={modelError}
                defaultEffort={null}
                disabled={running || disabled}
                onChange={onModelChange}
                onConfigureProviders={onConfigureProviders}
              />
              <DictationButton
                supported={dictation.supported}
                listening={dictation.listening}
                disabled={disabled}
                onToggle={dictation.toggle}
              />
              {running ? (
                <PromptInputStop stopping={aborting} onClick={onAbort} />
              ) : activeQuestion !== null ? (
                <Button type="submit" size="sm" className="rounded-full px-3.5" disabled={!canSend}>
                  {questionDraft.isLastQuestion ? "Submit" : "Next"}
                </Button>
              ) : (
                <PromptInputSubmit disabled={!canSend} />
              )}
            </PromptInputActions>
          </PromptInputFooter>
        </PromptInput>
        {displayedError !== null && (
          <p className="mt-2 px-2 text-xs text-destructive">{displayedError}</p>
        )}
      </div>
    </div>
  );
}
