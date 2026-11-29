import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;
const MAX_FETCH_CHARS = 32 * 1024;
const MIN_READABLE_CHARS = 200;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BLOCKING_STATUSES = new Set([401, 403, 429, 451, 999]);
const LOGIN_WALL_PATH = /\/(authwall|login|signin|sign-in|i\/flow\/login)(\.\w+)?\/?$/i;
const LOGIN_WALL_TEXT = /See what['’]s happening|Continue with phone|JavaScript is not available/i;
const LOGIN_WALL_TEXT_WINDOW = 1_000;
const SEARCH_HINT =
  "A plain HTTP request cannot read this page. Search the web for it instead: results often summarize the page, and related public pages they link to may load with web_fetch (for example a person's LinkedIn posts when their profile needs a login).";
const BROWSER_HINT =
  "The browser skill is enabled in this profile, so you can also read the page in a real browser: run `agent-browser open <url>`, then `agent-browser snapshot -i`, then `agent-browser close`.";
const ENABLE_BROWSER_HINT =
  "A real browser may also get through: ask the user whether to enable the browser integration.";

export interface WebFetchInput {
  readonly url: string;
  readonly timeoutMs?: number;
  readonly browserEnabled: boolean;
}

export type WebFetchResult =
  | {
      readonly kind: "page";
      readonly url: string;
      readonly status: number;
      readonly contentType: string;
      readonly title?: string;
      readonly body: string;
      readonly truncated?: true;
    }
  | {
      readonly kind: "blocked";
      readonly url: string;
      readonly status: number;
      readonly reason: string;
      readonly hint: string;
    };

function validateUrl(rawUrl: string): URL {
  const parsed = URL.parse(rawUrl.trim());

  if (parsed === null || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    throw new Error(`Expected an http or https URL, got "${rawUrl}"`);
  }

  return parsed;
}

function isHtml(contentType: string): boolean {
  const lower = contentType.toLowerCase();

  return lower.includes("text/html") || lower.includes("application/xhtml+xml");
}

function isPlainText(contentType: string): boolean {
  const lower = contentType.toLowerCase();

  return (
    lower === "" ||
    lower.startsWith("text/") ||
    lower.includes("application/json") ||
    lower.includes("+json") ||
    lower.includes("application/xml") ||
    lower.includes("+xml")
  );
}

function htmlToMarkdown(html: string): { title?: string; markdown: string } {
  const { document } = parseHTML(html);
  const article = new Readability(document).parse();
  const turndown = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced" });

  turndown.remove(["script", "style", "noscript"]);

  if (article?.content) {
    const markdown = turndown.turndown(article.content).trim();
    const title = article.title?.trim();

    if (markdown !== "") {
      return {
        ...(title ? { title } : {}),
        markdown: title ? `# ${title}\n\n${markdown}` : markdown,
      };
    }
  }

  const fallbackHtml = document.body?.innerHTML ?? html;
  const fallbackMarkdown = turndown.turndown(fallbackHtml).trim();
  const fallbackTitle = document.title?.trim();

  return {
    ...(fallbackTitle ? { title: fallbackTitle } : {}),
    markdown: fallbackMarkdown,
  };
}

function isLoginRedirect(requested: URL, finalUrl: string): boolean {
  const final = URL.parse(finalUrl);

  return (
    final !== null &&
    LOGIN_WALL_PATH.test(final.pathname) &&
    !LOGIN_WALL_PATH.test(requested.pathname)
  );
}

function isLoginWallText(content: string): boolean {
  return LOGIN_WALL_TEXT.test(content.slice(0, LOGIN_WALL_TEXT_WINDOW));
}

export async function fetchWebPage(input: WebFetchInput): Promise<WebFetchResult> {
  const hint = `${SEARCH_HINT} ${input.browserEnabled ? BROWSER_HINT : ENABLE_BROWSER_HINT}`;
  const blocked = (response: Response, reason: string): WebFetchResult => ({
    kind: "blocked",
    url: response.url,
    status: response.status,
    reason,
    hint,
  });

  const target = validateUrl(input.url);
  const timeoutMs = Math.min(
    Math.max(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1_000),
    MAX_TIMEOUT_MS,
  );

  const response = await fetch(target, {
    method: "GET",
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "text/markdown, text/html;q=0.9, text/plain;q=0.8, application/json;q=0.8, */*;q=0.5",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });

  if (BLOCKING_STATUSES.has(response.status)) {
    await response.body?.cancel();

    return blocked(response, `HTTP ${response.status}`);
  }

  if (isLoginRedirect(target, response.url)) {
    await response.body?.cancel();

    return blocked(response, "redirected to a login page");
  }

  const contentType = response.headers.get("content-type") ?? "";

  if (!isHtml(contentType) && !isPlainText(contentType)) {
    await response.body?.cancel();
    throw new Error(`Unsupported content-type "${contentType}" from ${response.url}`);
  }

  const rawBody = await response.text();
  let title: string | undefined;
  let content = rawBody;

  if (isHtml(contentType)) {
    const extracted = htmlToMarkdown(rawBody);

    title = extracted.title;
    content = extracted.markdown;

    if (response.ok && content.length < MIN_READABLE_CHARS) {
      return blocked(response, "the page has almost no readable text without JavaScript");
    }

    if (response.ok && isLoginWallText(content)) {
      return blocked(response, "the page only shows a sign-up or login prompt");
    }
  }

  const truncated = content.length > MAX_FETCH_CHARS;
  const body = truncated ? content.slice(0, MAX_FETCH_CHARS) : content;

  return {
    kind: "page",
    url: response.url,
    status: response.status,
    contentType,
    ...(title !== undefined ? { title } : {}),
    body,
    ...(truncated ? { truncated: true } : {}),
  };
}
