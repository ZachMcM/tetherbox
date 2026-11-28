import type { KeyboardEvent, Ref } from "react";
import type { LlmModelOption, ModelSelection } from "@tetherbox/core/app";
import {
  PromptInput,
  PromptInputActions,
  PromptInputFooter,
  PromptInputStop,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@tetherbox/ui/components/prompt-input";
import { isSendShortcutEvent, usePreferences } from "../lib/preferences.ts";
import {
  AttachmentList,
  AttachmentButton,
  useComposerAttachments,
} from "./composer-attachments.tsx";
import { DictationButton, useComposerDictation } from "./composer-dictation.tsx";
import { ModelPicker } from "./model-picker.tsx";

export function SessionComposer({
  value,
  onValueChange,
  textareaRef,
  running,
  disabled,
  aborting = false,
  error = null,
  models,
  model,
  onModelChange,
  onConfigureProviders,
  onSend,
  onAbort,
}: {
  value: string;
  onValueChange: (value: string) => void;
  textareaRef?: Ref<HTMLTextAreaElement>;
  running: boolean;
  disabled: boolean;
  aborting?: boolean;
  error?: string | null;
  models: readonly LlmModelOption[];
  model: ModelSelection | null;
  onModelChange: (model: ModelSelection) => void;
  onConfigureProviders: () => void;
  onSend: (text: string) => Promise<void>;
  onAbort: () => void;
}) {
  const { preferences } = usePreferences();
  const attachments = useComposerAttachments();
  const dictation = useComposerDictation({
    value,
    onChange: onValueChange,
    disabled,
  });

  const submit = async () => {
    const trimmed = value.trim();

    if (trimmed === "" || disabled || model === null) {
      return;
    }

    dictation.abort();

    try {
      // TODO: Upload attachments once turns accept files.
      await onSend(trimmed);
      onValueChange("");
      attachments.clear();
    } catch {
      return;
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isSendShortcutEvent(event, preferences.sendShortcut)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <div className="border-t border-border bg-background/80 px-4 py-3 backdrop-blur-sm sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <PromptInput onSubmit={() => void submit()} {...attachments.dropTarget}>
          <AttachmentList attachments={attachments.attachments} onRemove={attachments.remove} />
          <PromptInputTextarea
            ref={textareaRef}
            value={value}
            onChange={(event) => {
              dictation.abort();
              onValueChange(event.target.value);
            }}
            onKeyDown={onKeyDown}
            onPaste={attachments.onPaste}
            placeholder="Reply…"
            rows={2}
            disabled={disabled}
          />
          <PromptInputFooter>
            <PromptInputTools>
              <AttachmentButton onFiles={attachments.add} />
              <DictationButton
                supported={dictation.supported}
                listening={dictation.listening}
                disabled={disabled}
                onToggle={dictation.toggle}
              />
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
              {running ? (
                <PromptInputStop stopping={aborting} onClick={onAbort} />
              ) : (
                <PromptInputSubmit disabled={disabled || value.trim() === "" || model === null} />
              )}
            </PromptInputActions>
          </PromptInputFooter>
        </PromptInput>
        {(error ?? dictation.error) !== null && (
          <p className="mt-2 px-2 text-xs text-destructive">{error ?? dictation.error}</p>
        )}
      </div>
    </div>
  );
}
