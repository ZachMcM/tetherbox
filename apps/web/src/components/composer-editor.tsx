import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { EditorContent, Extension, InputRule, useEditor } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { cn } from "@tetherbox/ui/lib/utils";
import { isSendShortcutEvent, type SendShortcut } from "../lib/preferences.ts";
import { serializeTiptapToMarkdown } from "../lib/tiptap-markdown.ts";

export interface ComposerEditorHandle {
  getMarkdown(): string;
  clear(): void;
  focus(): void;
}

const MARKDOWN_LINK_INPUT_REGEX = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/;

const MarkdownLinkInputRule = Extension.create({
  name: "markdownLinkInputRule",
  addInputRules() {
    return [
      new InputRule({
        find: MARKDOWN_LINK_INPUT_REGEX,
        handler: ({ state, range, match }) => {
          const label = match[1];
          const href = match[2];
          const linkMark = state.schema.marks.link;

          if (label === undefined || href === undefined || linkMark === undefined) {
            return null;
          }

          const { tr } = state;

          tr.replaceWith(
            range.from,
            range.to,
            state.schema.text(label, [linkMark.create({ href })]),
          );
          tr.removeStoredMark(linkMark);

          return null;
        },
      }),
    ];
  },
});

export function ComposerEditor({
  ref,
  placeholder,
  disabled = false,
  sendShortcut,
  className,
  onEmptyChange,
  onSubmit,
  onFiles,
}: {
  ref?: Ref<ComposerEditorHandle>;
  placeholder: string;
  disabled?: boolean;
  sendShortcut: SendShortcut;
  className?: string;
  onEmptyChange: (empty: boolean) => void;
  onSubmit: () => void;
  onFiles: (files: FileList) => void;
}) {
  const placeholderRef = useRef(placeholder);
  const sendShortcutRef = useRef(sendShortcut);
  const onSubmitRef = useRef(onSubmit);
  const onFilesRef = useRef(onFiles);
  const onEmptyChangeRef = useRef(onEmptyChange);

  useEffect(() => {
    placeholderRef.current = placeholder;
  }, [placeholder]);

  useEffect(() => {
    sendShortcutRef.current = sendShortcut;
  }, [sendShortcut]);

  useEffect(() => {
    onSubmitRef.current = onSubmit;
  }, [onSubmit]);

  useEffect(() => {
    onFilesRef.current = onFiles;
  }, [onFiles]);

  useEffect(() => {
    onEmptyChangeRef.current = onEmptyChange;
  }, [onEmptyChange]);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          HTMLAttributes: {
            rel: "noopener noreferrer nofollow",
            target: "_blank",
          },
        },
      }),
      MarkdownLinkInputRule,
      Placeholder.configure({
        placeholder: () => placeholderRef.current,
      }),
    ],
    [],
  );

  const editor = useEditor({
    extensions,
    editable: !disabled,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        class: "tiptap-composer-content outline-none",
      },
      handleKeyDown: (view, event) => {
        if (event.isComposing) {
          return false;
        }

        const shortcut = sendShortcutRef.current;

        if (shortcut === "mod-enter") {
          if (isSendShortcutEvent(event, shortcut)) {
            event.preventDefault();
            onSubmitRef.current();

            return true;
          }

          return false;
        }

        const inCodeBlock = view.state.selection.$from.parent.type.name === "codeBlock";
        let inListItem = false;

        for (let depth = view.state.selection.$from.depth; depth > 0; depth -= 1) {
          if (view.state.selection.$from.node(depth).type.name === "listItem") {
            inListItem = true;
            break;
          }
        }

        if (
          (inCodeBlock || inListItem) &&
          (event.metaKey || event.ctrlKey) &&
          event.key === "Enter"
        ) {
          event.preventDefault();
          onSubmitRef.current();

          return true;
        }

        if (!inCodeBlock && !inListItem && isSendShortcutEvent(event, shortcut)) {
          event.preventDefault();
          onSubmitRef.current();

          return true;
        }

        return false;
      },
      handlePaste: (_view, event) => {
        if (event.clipboardData !== null && event.clipboardData.files.length > 0) {
          event.preventDefault();
          onFilesRef.current(event.clipboardData.files);

          return true;
        }

        return false;
      },
      handleDrop: (_view, event) => {
        if (event.dataTransfer !== null && event.dataTransfer.files.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          onFilesRef.current(event.dataTransfer.files);

          return true;
        }

        return false;
      },
    },
    onUpdate: ({ editor: current }) => {
      onEmptyChangeRef.current(serializeTiptapToMarkdown(current.getJSON()) === "");
    },
  });

  useEffect(() => {
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    editor.view.dispatch(editor.state.tr);
  }, [editor, placeholder]);

  useImperativeHandle(
    ref,
    () => ({
      getMarkdown: () => serializeTiptapToMarkdown(editor.getJSON()),
      clear: () => {
        editor.commands.clearContent(true);
        onEmptyChangeRef.current(true);
      },
      focus: () => {
        editor.commands.focus("end");
      },
    }),
    [editor],
  );

  return (
    <div
      data-slot="input-group-control"
      data-disabled={disabled ? "true" : undefined}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled && !editor.isFocused) {
          editor.commands.focus("end");
        }
      }}
      className={cn(
        "max-h-48 min-h-12 w-full flex-1 cursor-text overflow-y-auto px-4 py-3 text-sm leading-relaxed",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
