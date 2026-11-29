import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { WebSearchMode } from "@tetherbox/core";

const ANTHROPIC_WEB_FETCH_MAX_CONTENT_TOKENS = 25_000;

type ToolEntry = Record<string, unknown>;

interface NativeTool {
  readonly entry: ToolEntry;
  readonly matches: (item: ToolEntry) => boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasTypePrefix(prefix: string): (item: ToolEntry) => boolean {
  return (item) => typeof item.type === "string" && item.type.startsWith(prefix);
}

function appendUnique(existing: unknown, tools: readonly NativeTool[]): unknown[] {
  const list = Array.isArray(existing) ? existing : [];
  const missing = tools.filter(
    (tool) => !list.some((item) => isRecord(item) && tool.matches(item)),
  );

  return [...list, ...missing.map((tool) => tool.entry)];
}

function injectNativeWebTools(
  payload: Record<string, unknown>,
  mode: WebSearchMode,
): Record<string, unknown> {
  switch (mode) {
    case "openrouter":
      return {
        ...payload,
        plugins: appendUnique(payload.plugins, [
          { entry: { id: "web" }, matches: (item) => item.id === "web" },
        ]),
      };
    case "openai-responses":
      return {
        ...payload,
        tools: appendUnique(payload.tools, [
          {
            entry: { type: "web_search" },
            matches: (item) => item.type === "web_search" || item.type === "web_search_preview",
          },
        ]),
      };
    case "anthropic-messages":
      return {
        ...payload,
        tools: appendUnique(payload.tools, [
          {
            entry: { type: "web_search_20250305", name: "web_search" },
            matches: hasTypePrefix("web_search_"),
          },
          {
            entry: {
              type: "web_fetch_20250910",
              name: "web_fetch",
              max_content_tokens: ANTHROPIC_WEB_FETCH_MAX_CONTENT_TOKENS,
            },
            matches: hasTypePrefix("web_fetch_"),
          },
        ]),
      };
    case "google-generative-ai": {
      const config = isRecord(payload.config) ? payload.config : {};

      return {
        ...payload,
        config: {
          ...config,
          tools: appendUnique(config.tools, [
            { entry: { googleSearch: {} }, matches: (item) => "googleSearch" in item },
            { entry: { urlContext: {} }, matches: (item) => "urlContext" in item },
          ]),
        },
      };
    }
    default: {
      const exhaustive: never = mode;

      return exhaustive;
    }
  }
}

export function createNativeWebToolsExtension(mode: WebSearchMode): ExtensionFactory {
  return (pi) => {
    pi.on("before_provider_request", (event) => {
      if (!isRecord(event.payload)) {
        return undefined;
      }

      return injectNativeWebTools(event.payload, mode);
    });
  };
}
