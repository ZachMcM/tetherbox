import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from "react";
import {
  EditorContent,
  Extension,
  InputRule,
  useEditor,
  type Editor,
  type JSONContent,
} from "@tiptap/react";
import { Plugin, type EditorState } from "@tiptap/pm/state";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { cn } from "@tetherbox/ui/lib/utils";
import {
  isSendShortcutEvent,
  TEXT_SIZE_CLASS,
  usePreferences,
  type SendShortcut,
} from "../lib/preferences.ts";
import { markdownProseClassName } from "./markdown.tsx";

export interface ComposerEditorHandle {
  focus(): void;
}

const LITERAL_PLACEHOLDER = /\uE000(\d+)\uE001/g;
const EDGE_WHITESPACE = /^(\s*)([\s\S]*?)(\s*)$/;

// The markdown serializer entity-encodes and backslash-escapes plain text. Swapping each
// non-code text run for a placeholder keeps typed characters literal in the sent message.
function getLiteralMarkdown(editor: Editor): string {
  const literals: string[] = [];

  const protect = (node: JSONContent, inCodeBlock: boolean): JSONContent => {
    const isCode = inCodeBlock || node.marks?.some((mark) => mark.type === "code") === true;
    const [, leading = "", core = "", trailing = ""] = EDGE_WHITESPACE.exec(node.text ?? "") ?? [];

    if (node.type === "text" && !isCode && core !== "") {
      literals.push(core);

      return { ...node, text: `${leading}\uE000${literals.length - 1}\uE001${trailing}` };
    }

    return node.content === undefined
      ? node
      : {
          ...node,
          content: node.content.map((child) =>
            protect(child, inCodeBlock || node.type === "codeBlock"),
          ),
        };
  };

  return editor.storage.markdown.manager
    .serialize(protect(editor.getJSON(), false))
    .replace(LITERAL_PLACEHOLDER, (_, index: string) => literals[Number(index)] ?? "");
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

// Deleting the last character keeps its marks for the next keystroke, so a leading
// code span would otherwise follow the user into an empty editor.
const DropCodeMarkWhenEmptied = Extension.create({
  name: "dropCodeMarkWhenEmptied",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _oldState, state) => {
          const code = state.schema.marks.code;

          if (
            code === undefined ||
            state.doc.textContent !== "" ||
            !transactions.some((transaction) => transaction.docChanged)
          ) {
            return null;
          }

          return state.tr.removeStoredMark(code);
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

  useLayoutEffect(() => {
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
      DropCodeMarkWhenEmptied,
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
      editorMarkdown.current = getLiteralMarkdown(current);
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

  const { preferences } = usePreferences();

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
        "max-h-60 min-h-16 w-full flex-1 cursor-text overflow-y-auto px-4 py-3",
        TEXT_SIZE_CLASS[preferences.textSize],
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <EditorContent editor={editor} />
    </div>
  );
}
