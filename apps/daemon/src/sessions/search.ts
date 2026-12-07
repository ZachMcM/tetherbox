import type { SessionDigestMessage } from "@tetherbox/core";

const SNIPPET_CONTEXT_BEFORE = 40;
const SNIPPET_LENGTH = 140;

export function findMessageSnippet(
  messages: readonly SessionDigestMessage[],
  query: string,
): string | undefined {
  const needle = query.toLowerCase();

  for (const message of messages) {
    const text = message.text.replace(/\s+/g, " ");
    const index = text.toLowerCase().indexOf(needle);

    if (index !== -1) {
      return snippetAround(text, index);
    }
  }

  return undefined;
}

function snippetAround(text: string, index: number): string {
  const start = Math.max(0, index - SNIPPET_CONTEXT_BEFORE);
  const end = Math.min(text.length, start + SNIPPET_LENGTH);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";

  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}
