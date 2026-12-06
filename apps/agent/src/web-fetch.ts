import { mkdtemp, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { detectSupportedImageMimeTypeFromFile } from "@earendil-works/pi-coding-agent";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import TurndownService from "turndown";
import { Type, type Static } from "typebox";
import { extractPdf, formatPdfText } from "./pdf.ts";

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 60_000;
const MAX_FETCH_CHARS = 32 * 1024;
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const MIN_READABLE_CHARS = 200;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BLOCKING_STATUSES = new Set([401, 403, 429, 451, 999]);
const LOGIN_WALL_PATH = /\/(authwall|login|signin|sign-in|i\/flow\/login)(\.\w+)?\/?$/i;
const LOGIN_WALL_TEXT = /See what['’]s happening|Continue with phone|JavaScript is not available/i;
const LOGIN_WALL_TEXT_WINDOW = 1_000;
const BLOCKED_HINT =
  "A plain HTTP request cannot read this page. Search the web for it instead: results often summarize the page, and related public pages they link to may load with web_fetch (for example a person's LinkedIn posts when their profile needs a login).";
const PDF_TRUNCATED_HINT =
  "Continue reading with read on path at nextOffset; this temporary file lasts until the turn ends.";

export interface WebFetchInput {
  readonly url: string;
  readonly timeoutMs?: number;
  readonly downloadsDir: string;
}

export const webFetchResultSchema = Type.Union([
  Type.Object({
    kind: Type.Literal("page"),
    url: Type.String(),
    status: Type.Integer(),
    contentType: Type.String(),
    title: Type.Optional(Type.String()),
    body: Type.String(),
    truncated: Type.Optional(Type.Literal(true)),
  }),
  Type.Object({
    kind: Type.Literal("pdf"),
    url: Type.String(),
    status: Type.Integer(),
    path: Type.String(),
    pages: Type.Integer(),
    title: Type.Optional(Type.String()),
    body: Type.String(),
    nextOffset: Type.Optional(Type.Integer()),
    hint: Type.Optional(Type.String()),
  }),
  Type.Object({
    kind: Type.Literal("image"),
    url: Type.String(),
    path: Type.String(),
  }),
  Type.Object({
    kind: Type.Literal("blocked"),
    url: Type.String(),
    status: Type.Integer(),
    reason: Type.String(),
    hint: Type.String(),
  }),
]);
export type WebFetchResult = Static<typeof webFetchResultSchema>;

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

function isPdfResponse(contentType: string, url: string): boolean {
  const lower = contentType.toLowerCase();

  return (
    lower.includes("application/pdf") ||
    (lower.includes("application/octet-stream") &&
      (URL.parse(url)?.pathname.toLowerCase().endsWith(".pdf") ?? false))
  );
}

function isImage(contentType: string): boolean {
  const lower = contentType.toLowerCase();

  return lower.startsWith("image/") && !lower.includes("+xml");
}

function tooLarge(url: string): Error {
  return new Error(
    `${url} is larger than the ${MAX_DOWNLOAD_BYTES / 1024 / 1024} MB download limit`,
  );
}

async function readCappedBytes(response: Response): Promise<Uint8Array> {
  if (Number(response.headers.get("content-length")) > MAX_DOWNLOAD_BYTES) {
    await response.body?.cancel();
    throw tooLarge(response.url);
  }

  if (response.body === null) {
    return new Uint8Array();
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  for await (const chunk of response.body) {
    total += chunk.byteLength;

    if (total > MAX_DOWNLOAD_BYTES) {
      throw tooLarge(response.url);
    }

    chunks.push(chunk);
  }

  return Buffer.concat(chunks);
}

async function saveDownload(downloadsDir: string, url: string, bytes: Uint8Array): Promise<string> {
  const pathname = URL.parse(url)?.pathname ?? "";
  const name = basename(pathname).replace(/[^\w.-]/g, "_") || "download";
  const path = join(await mkdtemp(join(downloadsDir, "fetch-")), name);

  await writeFile(path, bytes);

  return path;
}

function leadingLines(text: string, maxChars: number): { body: string; nextOffset?: number } {
  if (text.length <= maxChars) {
    return { body: text };
  }

  const cut = text.lastIndexOf("\n", maxChars);
  const body = text.slice(0, cut > 0 ? cut : maxChars);

  return { body, nextOffset: body.split("\n").length + 1 };
}

async function fetchedPdf(
  response: Response,
  downloadsDir: string,
): Promise<Extract<WebFetchResult, { kind: "pdf" }>> {
  const bytes = await readCappedBytes(response);
  const path = await saveDownload(downloadsDir, response.url, bytes);
  const pdf = await extractPdf(bytes);
  const leading = leadingLines(formatPdfText(pdf), MAX_FETCH_CHARS);

  return {
    kind: "pdf",
    url: response.url,
    status: response.status,
    path,
    pages: pdf.pages.length,
    ...(pdf.title !== undefined ? { title: pdf.title } : {}),
    ...leading,
    ...(leading.nextOffset !== undefined ? { hint: PDF_TRUNCATED_HINT } : {}),
  };
}

async function fetchedImage(
  response: Response,
  contentType: string,
  downloadsDir: string,
): Promise<Extract<WebFetchResult, { kind: "image" }>> {
  const path = await saveDownload(downloadsDir, response.url, await readCappedBytes(response));

  if ((await detectSupportedImageMimeTypeFromFile(path)) === null) {
    throw new Error(`Unsupported image format "${contentType}" from ${response.url}`);
  }

  return { kind: "image", url: response.url, path };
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

function blocked(response: Response, reason: string): WebFetchResult {
  return {
    kind: "blocked",
    url: response.url,
    status: response.status,
    reason,
    hint: BLOCKED_HINT,
  };
}

export async function fetchWebPage(input: WebFetchInput): Promise<WebFetchResult> {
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
      Accept:
        "text/markdown, text/html;q=0.9, text/plain;q=0.8, application/json;q=0.8, application/pdf;q=0.8, */*;q=0.5",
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

  if (isPdfResponse(contentType, response.url)) {
    return fetchedPdf(response, input.downloadsDir);
  }

  if (isImage(contentType)) {
    return fetchedImage(response, contentType, input.downloadsDir);
  }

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
