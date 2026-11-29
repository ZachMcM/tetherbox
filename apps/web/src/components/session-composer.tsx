import type { Ref } from "react";
import { PencilIcon, XIcon } from "lucide-react";
import type { LlmModelOption, ModelSelection } from "@tetherbox/core/app";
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
import { ModelPicker } from "./model-picker.tsx";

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
  onModelChange,
  onConfigureProviders,
  editing = null,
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
  onModelChange: (model: ModelSelection) => void;
  onConfigureProviders: () => void;
  editing?: { keptAttachmentCount: number; onCancel: () => void } | null;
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

  const text = value.trim();
  const canSend =
    !disabled &&
    model !== null &&
    (text !== "" || attachments.attachments.length > 0 || (editing?.keptAttachmentCount ?? 0) > 0);
  const displayedError = error ?? attachments.error ?? dictation.error;

  const submit = async () => {
    const submitted = attachments.attachments;

    if (!canSend) {
      return;
    }

    dictation.abort();

    try {
      await onSend({ text, files: submitted.map((attachment) => attachment.file) });
      onValueChange("");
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
            <Button type="button" variant="ghost" size="xs" onClick={editing.onCancel}>
              <XIcon className="size-3.5" />
              Cancel
            </Button>
          </div>
        )}
        <PromptInput onSubmit={() => void submit()} {...attachments.dropTarget}>
          <AttachmentList attachments={attachments.attachments} onRemove={attachments.remove} />
          <ComposerEditor
            ref={editorRef}
            value={value}
            onChange={(markdown) => {
              dictation.abort();
              onValueChange(markdown);
            }}
            placeholder="Reply…"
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
                disabled={running}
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
