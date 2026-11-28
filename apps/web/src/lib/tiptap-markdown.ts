import type { JSONContent } from "@tiptap/react";

type TiptapMark = NonNullable<JSONContent["marks"]>[number];

function wrapInlineCode(text: string): string {
  const longestRun = Math.max(0, ...Array.from(text.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(longestRun + 1);
  const needsPadding = text.startsWith("`") || text.endsWith("`");

  return needsPadding ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function serializeTextWithMarks(text: string, marks: readonly TiptapMark[] | undefined): string {
  if (marks === undefined || marks.length === 0) {
    return text;
  }

  const hasCode = marks.some((mark) => mark.type === "code");
  let output = hasCode ? wrapInlineCode(text) : text;

  for (const mark of marks) {
    switch (mark.type) {
      case "code":
        break;
      case "bold":
        output = `**${output}**`;
        break;
      case "italic":
        output = `*${output}*`;
        break;
      case "strike":
        output = `~~${output}~~`;
        break;
      case "link": {
        const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : "";

        if (href !== "") {
          output = `[${output}](${href})`;
        }

        break;
      }
      default:
        break;
    }
  }

  return output;
}

function serializeInline(nodes: readonly JSONContent[] | undefined): string {
  if (nodes === undefined) {
    return "";
  }

  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return serializeTextWithMarks(node.text ?? "", node.marks);
        case "hardBreak":
          return "\n";
        default:
          return serializeInline(node.content);
      }
    })
    .join("");
}

function indentLines(text: string, prefix: string): string {
  return text
    .split("\n")
    .map((line) => (line === "" ? "" : `${prefix}${line}`))
    .join("\n");
}

function serializeListItem(item: JSONContent, marker: string): string {
  const children = item.content ?? [];

  if (children.length === 0) {
    return marker.trimEnd();
  }

  const continuationIndent = " ".repeat(marker.length);
  const parts: string[] = [];

  children.forEach((child, index) => {
    const rendered = serializeBlock(child);

    if (index === 0) {
      const lines = rendered.split("\n");
      const firstLine = `${marker}${lines[0] ?? ""}`;
      const rest = lines
        .slice(1)
        .map((line) => (line === "" ? "" : `${continuationIndent}${line}`));

      parts.push([firstLine, ...rest].join("\n"));
    } else if (child.type === "bulletList" || child.type === "orderedList") {
      parts.push(indentLines(rendered, continuationIndent));
    } else {
      parts.push(`\n${indentLines(rendered, continuationIndent)}`);
    }
  });

  return parts.join("\n");
}

function serializeCodeBlock(node: JSONContent): string {
  const language = typeof node.attrs?.language === "string" ? node.attrs.language : "";
  const code = (node.content ?? []).map((child) => child.text ?? "").join("");
  const longestFence = Math.max(
    2,
    ...Array.from(code.matchAll(/^`+/gm), (match) => match[0].length),
  );
  const fence = "`".repeat(longestFence + 1);

  return `${fence}${language}\n${code}\n${fence}`;
}

function serializeBlock(node: JSONContent): string {
  switch (node.type) {
    case "paragraph":
      return serializeInline(node.content);
    case "heading": {
      const rawLevel = typeof node.attrs?.level === "number" ? node.attrs.level : 1;
      const level = Math.min(6, Math.max(1, Math.round(rawLevel)));

      return `${"#".repeat(level)} ${serializeInline(node.content)}`;
    }
    case "codeBlock":
      return serializeCodeBlock(node);
    case "blockquote": {
      const inner = serializeBlocks(node.content);

      return inner
        .split("\n")
        .map((line) => (line === "" ? ">" : `> ${line}`))
        .join("\n");
    }
    case "bulletList":
      return (node.content ?? []).map((item) => serializeListItem(item, "- ")).join("\n");
    case "orderedList": {
      const start = typeof node.attrs?.start === "number" ? node.attrs.start : 1;

      return (node.content ?? [])
        .map((item, index) => serializeListItem(item, `${start + index}. `))
        .join("\n");
    }
    case "horizontalRule":
      return "---";
    default:
      return serializeInline(node.content);
  }
}

function serializeBlocks(nodes: readonly JSONContent[] | undefined): string {
  if (nodes === undefined || nodes.length === 0) {
    return "";
  }

  return nodes.map(serializeBlock).join("\n\n");
}

export function serializeTiptapToMarkdown(doc: JSONContent): string {
  return serializeBlocks(doc.content).trim();
}
