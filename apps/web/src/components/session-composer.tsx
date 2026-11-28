import { useRef, useState } from "react";
import type { LlmModelOption, ModelSelection } from "@tetherbox/core/app";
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
import { ModelPicker } from "./model-picker.tsx";

export function SessionComposer({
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
  running: boolean;
  disabled: boolean;
  aborting?: boolean;
  error?: string | null;
  models: readonly LlmModelOption[];
  model: ModelSelection | null;
  onModelChange: (model: ModelSelection) => void;
  onConfigureProviders: () => void;
  onSend: (payload: { text: string; files: File[] }) => Promise<void>;
  onAbort: () => void;
}) {
  const editorRef = useRef<ComposerEditorHandle>(null);
  const [isEmpty, setIsEmpty] = useState(true);
  const { preferences } = usePreferences();
  const attachments = useComposerAttachments();

  const canSend = !disabled && model !== null && (!isEmpty || attachments.attachments.length > 0);
  const displayedError = attachments.error ?? error;

  const submit = async () => {
    const markdown = editorRef.current?.getMarkdown() ?? "";
    const submitted = attachments.attachments;

    if ((markdown === "" && submitted.length === 0) || disabled || model === null) {
      return;
    }

    try {
      await onSend({ text: markdown, files: submitted.map((attachment) => attachment.file) });
      editorRef.current?.clear();
      attachments.remove(...submitted.map((attachment) => attachment.id));
    } catch {
      return;
    }
  };

  return (
    <div className="border-t border-border bg-background/80 px-4 py-3 backdrop-blur-sm sm:px-6">
      <div className="mx-auto w-full max-w-3xl">
        <PromptInput onSubmit={() => void submit()} {...attachments.dropTarget}>
          <AttachmentList attachments={attachments.attachments} onRemove={attachments.remove} />
          <ComposerEditor
            ref={editorRef}
            placeholder="Reply…"
            disabled={disabled}
            sendShortcut={preferences.sendShortcut}
            onEmptyChange={setIsEmpty}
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
