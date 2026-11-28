import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { EditorContent, Extension, InputRule, useEditor } from "@tiptap/react";
import type { EditorState } from "@tiptap/pm/state";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { cn } from "@tetherbox/ui/lib/utils";
import { isSendShortcutEvent, type SendShortcut } from "../lib/preferences.ts";
import { markdownProseClassName } from "./markdown.tsx";

export interface ComposerEditorHandle {
  focus(): void;
}

const MarkdownLinkInputRule = Extension.create({
  name: "markdownLinkInputRule",
  addInputRules() {
    return [
      new InputRule({
        find: /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/,
        handler: ({ state, range, match }) => {
          const [, label, href] = match;
          const linkMark = state.schema.marks.link;

          if (label === undefined || href === undefined || linkMark === undefined) {
            return null;
          }

          state.tr
            .replaceWith(
              range.from,
              range.to,
              state.schema.text(label, [linkMark.create({ href })]),
            )
            .removeStoredMark(linkMark);
        },
      }),
    ];
  },
});

function isInListOrCodeBlock(state: EditorState): boolean {
  const { $from } = state.selection;

  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;

    if (name === "listItem" || name === "codeBlock") {
      return true;
    }
  }

  return false;
}

export function ComposerEditor({
  ref,
  value,
  placeholder,
  disabled = false,
  sendShortcut,
  className,
  onChange,
  onSubmit,
  onFiles,
}: {
  ref?: Ref<ComposerEditorHandle> | undefined;
  value: string;
  placeholder: string;
  disabled?: boolean;
  sendShortcut: SendShortcut;
  className?: string;
  onChange: (markdown: string) => void;
  onSubmit: () => void;
  onFiles: (files: FileList) => void;
}) {
  const latest = useRef({ placeholder, sendShortcut, onChange, onSubmit, onFiles });
  const editorMarkdown = useRef(value);

  useEffect(() => {
    latest.current = { placeholder, sendShortcut, onChange, onSubmit, onFiles };
  });

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        underline: false,
        link: {
          openOnClick: false,
          HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
        },
      }),
      Markdown,
      MarkdownLinkInputRule,
      Placeholder.configure({ placeholder: () => latest.current.placeholder }),
    ],
    [],
  );

  const editor = useEditor({
    extensions,
    content: value,
    contentType: "markdown",
    editable: !disabled,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        class: cn("tiptap-composer-content outline-none", markdownProseClassName),
      },
      handleKeyDown: (view, event) => {
        if (event.isComposing) {
          return false;
        }

        const { sendShortcut: shortcut } = latest.current;
        const sends =
          shortcut === "enter" && isInListOrCodeBlock(view.state)
            ? isSendShortcutEvent(event, "mod-enter")
            : isSendShortcutEvent(event, shortcut);

        if (!sends) {
          return false;
        }

        event.preventDefault();
        latest.current.onSubmit();

        return true;
      },
      handlePaste: (_view, event) => {
        if (event.clipboardData === null || event.clipboardData.files.length === 0) {
          return false;
        }

        event.preventDefault();
        latest.current.onFiles(event.clipboardData.files);

        return true;
      },
      handleDrop: (_view, event) => {
        if (event.dataTransfer === null || event.dataTransfer.files.length === 0) {
          return false;
        }

        event.preventDefault();
        event.stopPropagation();
        latest.current.onFiles(event.dataTransfer.files);

        return true;
      },
    },
    onUpdate: ({ editor: current }) => {
      editorMarkdown.current = current.getMarkdown();
      latest.current.onChange(editorMarkdown.current);
    },
  });

  useEffect(() => {
    if (value !== editorMarkdown.current) {
      editorMarkdown.current = value;
      editor.commands.setContent(value, { contentType: "markdown", emitUpdate: false });
    }
  }, [editor, value]);

  useEffect(() => {
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  useEffect(() => {
    editor.view.dispatch(editor.state.tr);
  }, [editor, placeholder]);

  useImperativeHandle(
    ref,
    () => ({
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
        "max-h-48 min-h-12 w-full flex-1 cursor-text overflow-y-auto px-4 py-3",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
