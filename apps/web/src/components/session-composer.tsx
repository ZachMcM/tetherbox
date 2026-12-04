import type { Ref } from "react";
import { PencilIcon, XIcon } from "lucide-react";
import type { ModelSelection } from "@tetherbox/core/app";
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
  type ComposerAttachmentsSource,
} from "./composer-attachments.tsx";
import { ComposerEditor, type ComposerEditorHandle } from "./composer-editor.tsx";
import { DictationButton, useComposerDictation } from "./composer-dictation.tsx";
import { QuestionTray, useQuestionDraft, type PendingQuestionnaire } from "./question-tray.tsx";

export type ComposerQuestionState =
  | (PendingQuestionnaire & { kind: "open"; onDismiss: () => void })
  | { kind: "dismissed"; onReopen: () => void };

export function SessionComposer({
  value,
  onValueChange,
  attachmentsSource = { kind: "local" },
  editorRef,
  running,
  disabled,
  aborting = false,
  error = null,
  model,
  editing = null,
  pendingQuestion = null,
  onSend,
  onAbort,
}: {
  value: string;
  onValueChange: (value: string) => void;
  attachmentsSource?: ComposerAttachmentsSource;
  editorRef?: Ref<ComposerEditorHandle>;
  running: boolean;
  disabled: boolean;
  aborting?: boolean;
  error?: string | null;
  model: ModelSelection | null;
  editing?: { id: string; keptAttachmentCount: number; onCancel: () => void } | null;
  pendingQuestion?: ComposerQuestionState | null;
  onSend: (payload: { text: string; files: File[]; kind: "message" | "question" }) => Promise<void>;
  onAbort: () => void;
}) {
  const { preferences } = usePreferences();
  const visibleQuestion = editing === null && !running ? pendingQuestion : null;
  const activeQuestion = visibleQuestion?.kind === "open" ? visibleQuestion : null;
  const dismissedQuestion = visibleQuestion?.kind === "dismissed" ? visibleQuestion : null;
  const questionDraft = useQuestionDraft({ activeQuestion });

  const editorValue = activeQuestion !== null ? questionDraft.currentText : value;
  const setEditorValue = activeQuestion !== null ? questionDraft.setCurrentText : onValueChange;
  const editorKey =
    editing !== null
      ? `editing:${editing.id}`
      : activeQuestion !== null
        ? `question:${activeQuestion.toolCallId}:${questionDraft.stepIndex}`
        : "reply";

  const attachments = useComposerAttachments(
    editing !== null
      ? { kind: "local", scope: `editing:${editing.id}` }
      : activeQuestion !== null
        ? { kind: "local", scope: `question:${activeQuestion.toolCallId}` }
        : attachmentsSource,
    disabled,
  );
  const dictation = useComposerDictation({
    value: editorValue,
    onChange: setEditorValue,
    disabled,
  });

  const text = value.trim();
  const canSend =
    activeQuestion !== null
      ? !disabled && model !== null && questionDraft.canAdvance
      : !disabled &&
        model !== null &&
        (text !== "" ||
          attachments.attachments.length > 0 ||
          (editing?.keptAttachmentCount ?? 0) > 0);
  const displayedError = questionDraft.error ?? error ?? attachments.error ?? dictation.error;

  const submit = async () => {
    let outgoingText = text;
    const submittingQuestion = activeQuestion !== null;

    if (submittingQuestion) {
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
      await onSend({
        text: outgoingText,
        files: submitted.map((attachment) => attachment.file),
        kind: submittingQuestion ? "question" : "message",
      });

      if (submittingQuestion) {
        questionDraft.reset();
      } else {
        onValueChange("");
      }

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
                dismissedQuestion.onReopen();
              }}
            >
              Show
            </Button>
          </div>
        )}
        {activeQuestion !== null && (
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
              activeQuestion.onDismiss();
            }}
          />
        )}
        <PromptInput onSubmit={() => void submit()} {...attachments.dropTarget}>
          <AttachmentList
            attachments={attachments.attachments}
            onRemove={attachments.remove}
            disabled={disabled}
          />
          <ComposerEditor
            key={editorKey}
            ref={editorRef}
            value={editorValue}
            onChange={(markdown) => {
              dictation.abort();
              setEditorValue(markdown);
            }}
            placeholder={questionDraft.placeholder ?? "Reply…"}
            disabled={disabled}
            sendShortcut={preferences.sendShortcut}
            onSubmit={() => void submit()}
            onFiles={attachments.add}
          />
          <PromptInputFooter>
            <PromptInputTools>
              <AttachmentButton onFiles={attachments.add} disabled={disabled} />
            </PromptInputTools>
            <PromptInputActions>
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
