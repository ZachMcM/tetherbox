import type { SessionDigestMessage } from "@tetherbox/core";

const SNIPPET_CONTEXT_BEFORE = 40;
const SNIPPET_CONTEXT_AFTER = 100;

export function findMessageSnippet(
  messages: readonly SessionDigestMessage[],
  query: string,
): string | undefined {
  const pattern = new RegExp(escapeRegExp(collapseWhitespace(query)), "i");

  for (const message of messages) {
    const text = collapseWhitespace(message.text);
    const match = pattern.exec(text);

    if (match !== null) {
      return snippetAround(text, match.index, match[0].length);
    }
  }

  return undefined;
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function snippetAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - SNIPPET_CONTEXT_BEFORE);
  const end = Math.min(text.length, index + length + SNIPPET_CONTEXT_AFTER);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";

  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}
