import {
  defineTool,
  type ExtensionContext,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { clampThinkingLevel } from "@earendil-works/pi-ai";
import { getDisabledGoogleThinkingConfig } from "@earendil-works/pi-ai/api/google-shared";
import type { WebSearchMode } from "@tetherbox/core";
import { Type } from "typebox";
import { z } from "zod";

type SearchModel = NonNullable<ExtensionContext["model"]>;

interface WebSearchSource {
  title: string;
  url: string;
}

interface WebSearchAnswer {
  text: string;
  sources: WebSearchSource[];
}

interface SearchRequest {
  model: SearchModel;
  apiKey: string | undefined;
  headers: Headers;
  query: string;
  signal: AbortSignal | undefined;
}

const MAX_OUTPUT_TOKENS = 4096;
const MAX_SEARCHES = 5;
const GEMINI_PRO_MIN_THINKING_BUDGET = 128;
const SEARCH_INSTRUCTIONS =
  "Search the web to answer the user's query. Reply with concise findings and give the source URL for every claim.";
const CLAUDE_CODE_IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude.";
const CLAUDE_CODE_USER_AGENT = "claude-cli/2.1.322";
const CODEX_JWT_CLAIM = "https://api.openai.com/auth";

function trimBase(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "");
}

function uniqueSources(sources: readonly WebSearchSource[]): WebSearchSource[] {
  const byUrl = new Map<string, WebSearchSource>();

  for (const source of sources) {
    if (!byUrl.has(source.url)) {
      byUrl.set(source.url, source);
    }
  }

  return [...byUrl.values()];
}

function pickSources(
  cited: readonly WebSearchSource[],
  found: readonly WebSearchSource[],
): WebSearchSource[] {
  return uniqueSources(cited.length > 0 ? cited : found);
}

async function postJson(
  url: string,
  { headers, signal }: SearchRequest,
  body: unknown,
): Promise<Response> {
  headers.set("content-type", "application/json");

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    ...(signal !== undefined ? { signal } : {}),
  });

  if (!response.ok) {
    throw new Error(`web search failed with ${response.status}: ${await response.text()}`);
  }

  return response;
}

function parseEach<T>(schema: z.ZodType<T>, items: readonly unknown[]): T[] {
  return items.flatMap((item) => {
    const parsed = schema.safeParse(item);

    return parsed.success ? [parsed.data] : [];
  });
}

const sourceSchema = z.object({ url: z.string(), title: z.string().nullish() });

function toSource({ url, title }: z.infer<typeof sourceSchema>): WebSearchSource {
  return { title: title ?? url, url };
}

const anthropicResponseSchema = z.object({ content: z.array(z.unknown()) });
const anthropicTextBlockSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
  citations: z.array(z.unknown()).nullish(),
});
const anthropicSearchResultBlockSchema = z.object({
  type: z.literal("web_search_tool_result"),
  content: z.array(z.unknown()),
});

async function searchAnthropic(request: SearchRequest): Promise<WebSearchAnswer> {
  const { model, apiKey, headers, query } = request;
  const isOAuth = apiKey?.includes("sk-ant-oat") === true;

  headers.set("anthropic-version", "2023-06-01");

  if (apiKey !== undefined && (isOAuth || model.provider === "github-copilot")) {
    headers.set("authorization", `Bearer ${apiKey}`);
  } else if (apiKey !== undefined) {
    headers.set("x-api-key", apiKey);
  }

  if (isOAuth) {
    headers.set("anthropic-beta", "claude-code-20250219,oauth-2025-04-20");
    headers.set("user-agent", CLAUDE_CODE_USER_AGENT);
    headers.set("x-app", "cli");
  }

  const base = trimBase(model.baseUrl);
  const url = base.endsWith("/v1") ? `${base}/messages` : `${base}/v1/messages`;
  const response = await postJson(url, request, {
    model: model.id,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: [
      ...(isOAuth ? [{ type: "text", text: CLAUDE_CODE_IDENTITY }] : []),
      { type: "text", text: SEARCH_INSTRUCTIONS },
    ],
    messages: [{ role: "user", content: query }],
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: MAX_SEARCHES }],
  });
  const { content } = anthropicResponseSchema.parse(await response.json());
  const textBlocks = parseEach(anthropicTextBlockSchema, content);
  const found = parseEach(anthropicSearchResultBlockSchema, content).flatMap((block) =>
    parseEach(sourceSchema, block.content).map(toSource),
  );
  const cited = textBlocks.flatMap((block) =>
    parseEach(sourceSchema, block.citations ?? []).map(toSource),
  );

  return {
    text: textBlocks.map((block) => block.text).join(""),
    sources: pickSources(cited, found),
  };
}

const responsesMessageSchema = z.object({
  type: z.literal("message"),
  content: z.array(
    z.object({
      text: z.string().optional(),
      annotations: z.array(z.unknown()).optional(),
    }),
  ),
});
const responsesUrlCitationSchema = sourceSchema.extend({ type: z.literal("url_citation") });
const responsesSearchCallSchema = z.object({
  type: z.literal("web_search_call"),
  action: z.object({ sources: z.array(z.unknown()).optional() }).optional(),
});

const responsesEventSchema = z.object({
  type: z.string(),
  response: z
    .object({
      output: z.array(z.unknown()).optional(),
      error: z.object({ message: z.string() }).nullish(),
      incomplete_details: z.object({ reason: z.string() }).nullish(),
    })
    .optional(),
  item: z.unknown().optional(),
  message: z.string().optional(),
});

interface FinalResponse {
  output: unknown[];
  incompleteReason: string | undefined;
}

async function* readSseData(response: Response): AsyncGenerator<string> {
  if (response.body === null) {
    throw new Error("web search returned an empty body");
  }

  const decoder = new TextDecoderStream();
  let buffer = "";

  for await (const chunk of response.body.pipeThrough(decoder)) {
    buffer = (buffer + chunk).replaceAll("\r\n", "\n");

    let boundary = buffer.indexOf("\n\n");

    while (boundary !== -1) {
      const data = buffer
        .slice(0, boundary)
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trimStart())
        .join("\n");

      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");

      if (data !== "" && data !== "[DONE]") {
        yield data;
      }
    }
  }
}

async function readFinalResponse(response: Response): Promise<FinalResponse> {
  const streamedItems: unknown[] = [];

  for await (const data of readSseData(response)) {
    const event = responsesEventSchema.parse(JSON.parse(data));

    switch (event.type) {
      case "response.output_item.done":
        streamedItems.push(event.item);
        break;
      case "response.completed":
      case "response.done":
      case "response.incomplete": {
        const output = event.response?.output ?? [];

        return {
          output: output.length > 0 ? output : streamedItems,
          incompleteReason: event.response?.incomplete_details?.reason,
        };
      }
      case "response.failed":
      case "error":
        throw new Error(
          `web search failed: ${event.response?.error?.message ?? event.message ?? data}`,
        );
      default:
        break;
    }
  }

  throw new Error("web search stream ended before the response completed");
}

const codexClaimsSchema = z.object({
  [CODEX_JWT_CLAIM]: z.object({ chatgpt_account_id: z.string().min(1) }),
});

function codexAccountId(token: string): string {
  try {
    const payload = Buffer.from(token.split(".")[1] ?? "", "base64url").toString();

    return codexClaimsSchema.parse(JSON.parse(payload))[CODEX_JWT_CLAIM].chatgpt_account_id;
  } catch (error) {
    throw new Error("the openai-codex credential has no ChatGPT account id", { cause: error });
  }
}

function codexResponsesUrl(baseUrl: string): string {
  const base = trimBase(baseUrl);

  if (base.endsWith("/codex/responses")) {
    return base;
  }

  return base.endsWith("/codex") ? `${base}/responses` : `${base}/codex/responses`;
}

function reasoningFor(model: SearchModel): { reasoning?: { effort: string } } {
  if (!model.reasoning) {
    return {};
  }

  const level = clampThinkingLevel(model, "low");

  return level === "off" ? {} : { reasoning: { effort: model.thinkingLevelMap?.[level] ?? level } };
}

async function searchOpenAiResponses(request: SearchRequest): Promise<WebSearchAnswer> {
  const { model, apiKey, headers, query } = request;
  const isCodex = model.api === "openai-codex-responses";
  const isGrok = /^grok([.-]|$)/i.test(model.id);

  if (apiKey !== undefined) {
    headers.set("authorization", `Bearer ${apiKey}`);
  }

  headers.set("accept", "text/event-stream");

  if (isCodex) {
    if (apiKey === undefined) {
      throw new Error("the openai-codex model has no credential");
    }

    headers.set("chatgpt-account-id", codexAccountId(apiKey));
    headers.set("originator", "pi");
    headers.set("OpenAI-Beta", "responses=experimental");
  }

  const response = await postJson(
    isCodex ? codexResponsesUrl(model.baseUrl) : `${trimBase(model.baseUrl)}/responses`,
    request,
    {
      model: model.id,
      instructions: SEARCH_INSTRUCTIONS,
      input: [
        {
          role: "user",
          content: isGrok ? query : [{ type: "input_text", text: query }],
        },
      ],
      tools: [{ type: "web_search" }],
      include: ["web_search_call.action.sources"],
      ...(isGrok ? {} : reasoningFor(model)),
      ...(isCodex ? {} : { max_output_tokens: MAX_OUTPUT_TOKENS }),
      stream: true,
      store: false,
    },
  );
  const { output, incompleteReason } = await readFinalResponse(response);
  const parts = parseEach(responsesMessageSchema, output).flatMap((message) => message.content);
  const text = parts.map((part) => part.text ?? "").join("");
  const cited = parts.flatMap((part) =>
    parseEach(responsesUrlCitationSchema, part.annotations ?? []).map(toSource),
  );
  const found = parseEach(responsesSearchCallSchema, output).flatMap((call) =>
    parseEach(sourceSchema, call.action?.sources ?? []).map(toSource),
  );

  if (incompleteReason !== undefined && text === "") {
    throw new Error(`web search stopped early: ${incompleteReason}`);
  }

  return { text, sources: pickSources(cited, found) };
}

const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }).optional(),
        groundingMetadata: z
          .object({
            groundingChunks: z
              .array(
                z.object({
                  web: z.object({ uri: z.string(), title: z.string().optional() }).optional(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

function geminiMinimalThinking(
  model: SearchModel,
): ReturnType<typeof getDisabledGoogleThinkingConfig> {
  const disabled = getDisabledGoogleThinkingConfig(model);

  return disabled.thinkingBudget === 0 && model.id.includes("pro")
    ? { thinkingBudget: GEMINI_PRO_MIN_THINKING_BUDGET }
    : disabled;
}

async function searchGemini(request: SearchRequest): Promise<WebSearchAnswer> {
  const { model, apiKey, headers, query } = request;

  if (apiKey !== undefined) {
    headers.set("x-goog-api-key", apiKey);
  }

  const response = await postJson(
    `${trimBase(model.baseUrl)}/models/${encodeURIComponent(model.id)}:generateContent`,
    request,
    {
      systemInstruction: { parts: [{ text: SEARCH_INSTRUCTIONS }] },
      contents: [{ role: "user", parts: [{ text: query }] }],
      tools: [{ google_search: {} }],
      generationConfig: {
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        ...(model.reasoning ? { thinkingConfig: geminiMinimalThinking(model) } : {}),
      },
    },
  );
  const candidate = geminiResponseSchema.parse(await response.json()).candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((part) => part.text ?? "").join("");
  const sources = (candidate?.groundingMetadata?.groundingChunks ?? []).flatMap((chunk) =>
    chunk.web === undefined
      ? []
      : [{ title: chunk.web.title ?? chunk.web.uri, url: chunk.web.uri }],
  );

  return { text, sources: uniqueSources(sources) };
}

const openRouterResponseSchema = z.object({
  choices: z.array(
    z.object({
      message: z.object({
        content: z.string().nullish(),
        annotations: z.array(z.object({ url_citation: sourceSchema.optional() })).optional(),
      }),
    }),
  ),
});

async function searchOpenRouter(request: SearchRequest): Promise<WebSearchAnswer> {
  const { model, apiKey, headers, query } = request;

  if (apiKey !== undefined) {
    headers.set("authorization", `Bearer ${apiKey}`);
  }

  const response = await postJson(
    `${trimBase(model.baseUrl).replace(/\/v1$/, "")}/v1/chat/completions`,
    request,
    {
      model: model.id,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages: [
        { role: "system", content: SEARCH_INSTRUCTIONS },
        { role: "user", content: query },
      ],
      plugins: [{ id: "web", max_results: MAX_SEARCHES }],
    },
  );
  const message = openRouterResponseSchema.parse(await response.json()).choices[0]?.message;
  const sources = (message?.annotations ?? []).flatMap((annotation) =>
    annotation.url_citation === undefined ? [] : [toSource(annotation.url_citation)],
  );

  return { text: message?.content ?? "", sources: uniqueSources(sources) };
}

function search(mode: WebSearchMode, request: SearchRequest): Promise<WebSearchAnswer> {
  switch (mode) {
    case "anthropic-messages":
      return searchAnthropic(request);
    case "openai-responses":
      return searchOpenAiResponses(request);
    case "google-generative-ai":
      return searchGemini(request);
    case "openrouter":
      return searchOpenRouter(request);
    default: {
      const exhaustive: never = mode;

      return exhaustive;
    }
  }
}

function requestHeaders(
  model: SearchModel,
  authHeaders: Record<string, string | null> | undefined,
  sessionId: string,
): Headers {
  const headers = new Headers();

  for (const [name, value] of Object.entries({ ...model.headers, ...authHeaders })) {
    if (value === null) {
      headers.delete(name);
    } else {
      headers.set(name, value);
    }
  }

  if (model.provider === "github-copilot") {
    headers.set("X-Initiator", "user");
    headers.set("Openai-Intent", "conversation-edits");
  }

  if (model.provider === "opencode") {
    headers.set("x-opencode-session", sessionId);
  }

  return headers;
}

function formatAnswer({ text, sources }: WebSearchAnswer): string {
  const answer = text.trim() === "" ? "The search returned no answer." : text.trim();

  if (sources.length === 0) {
    return `${answer}\n\nSources: none returned.`;
  }

  const list = sources.map((source, index) => `${index + 1}. ${source.title} — ${source.url}`);

  return `${answer}\n\nSources:\n${list.join("\n")}`;
}

export function createWebSearchTool(mode: WebSearchMode): ToolDefinition {
  return defineTool({
    name: "web_search",
    label: "Web search",
    description:
      "Search the web with the model provider's built-in search. Returns a short answer and the URLs it came from. Use web_fetch to read a specific page.",
    parameters: Type.Object({
      query: Type.String({ minLength: 1, maxLength: 1000 }),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const { model } = ctx;

      if (model === undefined) {
        throw new Error("web_search needs the session's model");
      }

      const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);

      if (!auth.ok) {
        throw new Error(auth.error);
      }

      const answer = await search(mode, {
        model,
        apiKey: auth.apiKey,
        headers: requestHeaders(model, auth.headers, ctx.sessionManager.getSessionId()),
        query: params.query,
        signal,
      });

      return {
        content: [{ type: "text", text: formatAnswer(answer) }],
        details: { sources: answer.sources },
      };
    },
  });
}
