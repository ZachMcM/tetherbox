import type { ModuleContext, ModuleToolResult, TetherboxModule } from "@tetherbox/core";

const SECRET_KEY = "GITHUB_TOKEN";
const API_ORIGIN = "https://api.github.com";
const MAX_RESULT_CHARS = 32 * 1024;
const MAX_ERROR_CHARS = 1000;
const MAX_BODY_CHARS = 4000;
const MAX_COMMENT_CHARS = 2000;
const MAX_FAILED_JOBS = 5;
const MAX_ERROR_LINES = 20;
const DEFAULT_LOG_LINES = 60;
const DEFAULT_COMMENT_LIMIT = 20;
const REPO_PATTERN = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const API_PATH_PATTERN = /^\/[A-Za-z0-9._~%:@+,=/-]*$/;
const ACTIONS_JOB_URL = /\/actions\/runs\/(\d+)\/job\/(\d+)/;
const LOG_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z /;
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "startup_failure", "action_required"]);
const DROPPED_RAW_KEYS = new Set(["node_id", "gravatar_id", "_links"]);

type JsonRecord = Record<string, unknown>;
type Query = Record<string, string | number | undefined>;
type Method = "GET" | "POST";

const repoProperty = { type: "string", description: "Repository as owner/name." } as const;
const numberProperty = { type: "number", description: "Issue or pull request number." } as const;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asObject(params: unknown): JsonRecord {
  return isRecord(params) ? params : {};
}

function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function login(value: unknown): string | undefined {
  return isRecord(value) ? str(value.login) : undefined;
}

function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== "string" || value === "") {
    return undefined;
  }

  return value.length > max
    ? `${value.slice(0, max)}\n[truncated ${value.length - max} chars]`
    : value;
}

function requireString(obj: JsonRecord, key: string): string {
  const value = obj[key];

  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Expected non-empty string for "${key}"`);
  }

  return value.trim();
}

function optionalString(obj: JsonRecord, key: string): string | undefined {
  const value = obj[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new Error(`Expected string for "${key}"`);
  }

  const trimmed = value.trim();

  return trimmed === "" ? undefined : trimmed;
}

function optionalBoolean(obj: JsonRecord, key: string): boolean | undefined {
  const value = obj[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "boolean") {
    throw new Error(`Expected boolean for "${key}"`);
  }

  return value;
}

function optionalInt(obj: JsonRecord, key: string, min: number, max: number): number | undefined {
  const value = obj[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`Expected integer for "${key}"`);
  }

  return Math.min(max, Math.max(min, value));
}

function requirePositiveInt(obj: JsonRecord, key: string): number {
  const value = obj[key];

  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new Error(`Expected positive integer for "${key}"`);
  }

  return value;
}

function requireRepo(obj: JsonRecord): string {
  const repo = requireString(obj, "repo");

  if (!REPO_PATTERN.test(repo)) {
    throw new Error(`Expected "repo" as owner/name, got "${repo}"`);
  }

  return repo;
}

function oneOf<T extends string>(
  obj: JsonRecord,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = optionalString(obj, key);

  if (value === undefined) {
    return undefined;
  }

  const match = allowed.find((option) => option === value);

  if (match === undefined) {
    throw new Error(`Expected "${key}" to be one of ${allowed.join(", ")}`);
  }

  return match;
}

function stringQuery(value: unknown): Query {
  if (value === undefined) {
    return {};
  }

  if (!isRecord(value)) {
    throw new Error('Expected "query" to be an object of string or number values');
  }

  const query: Query = {};

  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== "string" && typeof item !== "number") {
      throw new Error(`Expected string or number for query parameter "${key}"`);
    }

    query[key] = item;
  }

  return query;
}

function apiUrl(path: string, query: Query = {}): URL {
  const url = new URL(path, API_ORIGIN);

  if (url.origin !== API_ORIGIN) {
    throw new Error(`Refusing to call ${url.origin}; only ${API_ORIGIN} is allowed`);
  }

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  return url;
}

function repoPath(repo: string, suffix = ""): string {
  const [owner = "", name = ""] = repo.split("/");

  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${suffix}`;
}

function describeFailure(status: number, body: string): string {
  const hint =
    status === 401
      ? " The token is invalid or expired. Call request_setup for module/github."
      : status === 403 || status === 404
        ? " The token may lack access to this repository or the permission this call needs."
        : "";

  return `GitHub API returned ${status}: ${body.slice(0, MAX_ERROR_CHARS)}${hint}`;
}

function missingSecretResult(): ModuleToolResult {
  return {
    kind: "text",
    text: `Missing ${SECRET_KEY}. Call request_setup for module/github.`,
  };
}

async function send(
  ctx: ModuleContext,
  { method, url, body }: { method: Method; url: URL; body?: unknown },
): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "tetherbox",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const requestInit: RequestInit = { method, headers, redirect: "manual" };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    requestInit.body = JSON.stringify(body);
  }

  return ctx.fetchWithSecret(SECRET_KEY, url, requestInit);
}

async function github(
  ctx: ModuleContext,
  method: Method,
  path: string,
  { query, body }: { query?: Query; body?: unknown } = {},
): Promise<unknown> {
  const response = await send(ctx, { method, url: apiUrl(path, query), body });
  const raw = await response.text();

  if (!response.ok) {
    throw new Error(describeFailure(response.status, raw));
  }

  if (raw.trim() === "") {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function cappedJson(value: unknown): ModuleToolResult {
  const serialized = JSON.stringify(value ?? null, null, 2);

  if (serialized.length <= MAX_RESULT_CHARS) {
    return { kind: "json", value: value ?? null };
  }

  return { kind: "json", value: { truncated: true, body: serialized.slice(0, MAX_RESULT_CHARS) } };
}

function labelNames(value: unknown): string[] {
  return records(value).flatMap((label) => {
    const name = str(label.name);

    return name === undefined ? [] : [name];
  });
}

function issueSummary(issue: JsonRecord) {
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    author: login(issue.user),
    labels: labelNames(issue.labels),
    assignees: records(issue.assignees).map(login),
    comments: issue.comments,
    updatedAt: issue.updated_at,
    url: issue.html_url,
  };
}

function prSummary(pr: JsonRecord) {
  const head = isRecord(pr.head) ? pr.head : {};
  const base = isRecord(pr.base) ? pr.base : {};

  return {
    number: pr.number,
    title: pr.title,
    state: pr.merged_at ? "merged" : pr.state,
    draft: pr.draft,
    author: login(pr.user),
    head: head.ref,
    base: base.ref,
    updatedAt: pr.updated_at,
    url: pr.html_url,
  };
}

function searchSummary(item: JsonRecord) {
  return {
    number: item.number,
    title: item.title,
    state: item.state,
    author: login(item.user),
    labels: labelNames(item.labels),
    comments: item.comments,
    updatedAt: item.updated_at,
    url: item.html_url,
  };
}

function commentSummary(comment: JsonRecord) {
  return {
    author: login(comment.user),
    createdAt: comment.created_at,
    body: clip(comment.body, MAX_COMMENT_CHARS),
    url: comment.html_url,
  };
}

async function recentComments(
  ctx: ModuleContext,
  repo: string,
  number: number,
  limit: number,
): Promise<ReturnType<typeof commentSummary>[]> {
  if (limit === 0) {
    return [];
  }

  const comments = records(
    await github(ctx, "GET", repoPath(repo, `/issues/${number}/comments`), {
      query: { per_page: 100 },
    }),
  );

  return comments.slice(-limit).map(commentSummary);
}

async function searchIssues(
  ctx: ModuleContext,
  repo: string,
  kind: "issue" | "pr",
  search: string,
  limit: number,
): Promise<ModuleToolResult> {
  const result = asObject(
    await github(ctx, "GET", "/search/issues", {
      query: { q: `repo:${repo} is:${kind} ${search}`, per_page: limit },
    }),
  );

  return cappedJson({
    total: result.total_count,
    items: records(result.items).map(searchSummary),
  });
}

function summarizeChecks(checkRuns: JsonRecord[], statuses: JsonRecord[]) {
  const checks = [
    ...checkRuns.map((run) => {
      const ids = ACTIONS_JOB_URL.exec(str(run.details_url) ?? "");

      return {
        name: run.name,
        status: run.status,
        conclusion: run.conclusion ?? undefined,
        checkRunId: run.id,
        workflowRunId: ids?.[1] === undefined ? undefined : Number(ids[1]),
        url: run.html_url,
      };
    }),
    ...statuses.map((status) => ({
      name: status.context,
      status: status.state === "pending" ? "in_progress" : "completed",
      conclusion: status.state === "pending" ? undefined : status.state,
      description: status.description ?? undefined,
      url: status.target_url ?? undefined,
    })),
  ];
  const failing = checks.filter(
    (check) => typeof check.conclusion === "string" && isFailedConclusion(check.conclusion),
  );
  const pending = checks.filter((check) => check.status !== "completed");
  const state =
    checks.length === 0
      ? "none"
      : failing.length > 0
        ? "failing"
        : pending.length > 0
          ? "pending"
          : "passing";

  return {
    state,
    counts: { total: checks.length, failing: failing.length, pending: pending.length },
    checks,
  };
}

function isFailedConclusion(conclusion: string): boolean {
  return FAILED_CONCLUSIONS.has(conclusion) || conclusion === "error";
}

function cleanLogLine(line: string): string {
  return line.replace(LOG_TIMESTAMP, "").replace(ANSI_ESCAPE, "").trimEnd();
}

function summarizeLog(log: string, tailLines: number) {
  const lines = log.split(/\r?\n/).map(cleanLogLine);

  while (lines.length > 0 && lines.at(-1) === "") {
    lines.pop();
  }

  return {
    errors: lines.filter((line) => line.includes("##[error]")).slice(0, MAX_ERROR_LINES),
    tail: lines.slice(-tailLines).join("\n"),
  };
}

async function jobLog(ctx: ModuleContext, repo: string, jobId: number): Promise<string> {
  const response = await send(ctx, {
    method: "GET",
    url: apiUrl(repoPath(repo, `/actions/jobs/${jobId}/logs`)),
  });

  if (response.ok) {
    return response.text();
  }

  const location = response.headers.get("location");

  if (response.status < 300 || response.status >= 400 || location === null) {
    throw new Error(describeFailure(response.status, await response.text()));
  }

  await response.body?.cancel();

  const logs = await fetch(location);

  if (!logs.ok) {
    throw new Error(`Downloading the job log returned ${logs.status}`);
  }

  return logs.text();
}

async function annotations(ctx: ModuleContext, repo: string, checkRunId: number) {
  const items = records(
    await github(ctx, "GET", repoPath(repo, `/check-runs/${checkRunId}/annotations`), {
      query: { per_page: 50 },
    }),
  );

  return items
    .filter((item) => item.annotation_level === "failure" || item.annotation_level === "warning")
    .map((item) => ({
      level: item.annotation_level,
      path: item.path,
      line: item.start_line,
      message: clip(item.message, MAX_COMMENT_CHARS),
    }));
}

async function failedJobSummary(
  ctx: ModuleContext,
  repo: string,
  job: JsonRecord,
  tailLines: number,
) {
  const jobId = Number(job.id);
  const [notes, log] = await Promise.all([
    annotations(ctx, repo, jobId).catch((error: unknown) => describeError(error)),
    jobLog(ctx, repo, jobId)
      .then((text) => summarizeLog(text, tailLines))
      .catch((error: unknown) => describeError(error)),
  ]);

  return {
    jobId,
    name: job.name,
    conclusion: job.conclusion,
    url: job.html_url,
    failedSteps: records(job.steps)
      .filter((step) => typeof step.conclusion === "string" && isFailedConclusion(step.conclusion))
      .map((step) => step.name),
    annotations: notes,
    log,
  };
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function failedLogsForRun(
  ctx: ModuleContext,
  repo: string,
  runId: number,
  tailLines: number,
): Promise<ModuleToolResult> {
  const [run, jobs] = await Promise.all([
    github(ctx, "GET", repoPath(repo, `/actions/runs/${runId}`)).then(asObject),
    github(ctx, "GET", repoPath(repo, `/actions/runs/${runId}/jobs`), {
      query: { filter: "latest", per_page: 100 },
    }).then((value) => records(asObject(value).jobs)),
  ]);
  const failed = jobs.filter(
    (job) => typeof job.conclusion === "string" && isFailedConclusion(job.conclusion),
  );

  return cappedJson({
    runId,
    name: run.name,
    status: run.status,
    conclusion: run.conclusion,
    headBranch: run.head_branch,
    headSha: run.head_sha,
    url: run.html_url,
    failedJobs: await Promise.all(
      failed.slice(0, MAX_FAILED_JOBS).map((job) => failedJobSummary(ctx, repo, job, tailLines)),
    ),
    omittedFailedJobs: Math.max(0, failed.length - MAX_FAILED_JOBS),
  });
}

async function failedLogsForCheckRun(
  ctx: ModuleContext,
  repo: string,
  checkRunId: number,
  tailLines: number,
): Promise<ModuleToolResult> {
  const checkRun = asObject(await github(ctx, "GET", repoPath(repo, `/check-runs/${checkRunId}`)));
  const ids = ACTIONS_JOB_URL.exec(str(checkRun.details_url) ?? "");

  if (ids !== null) {
    const job = asObject(await github(ctx, "GET", repoPath(repo, `/actions/jobs/${checkRunId}`)));

    return cappedJson({
      workflowRunId: Number(ids[1]),
      ...(await failedJobSummary(ctx, repo, job, tailLines)),
    });
  }

  const output = asObject(checkRun.output);

  return cappedJson({
    checkRunId,
    name: checkRun.name,
    app: isRecord(checkRun.app) ? checkRun.app.slug : undefined,
    conclusion: checkRun.conclusion,
    url: checkRun.html_url,
    title: output.title ?? undefined,
    summary: clip(output.summary, MAX_BODY_CHARS),
    text: clip(output.text, MAX_BODY_CHARS),
    annotations: await annotations(ctx, repo, checkRunId),
  });
}

function compactRaw(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(compactRaw);
  }

  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) => !DROPPED_RAW_KEYS.has(key) && (key === "html_url" || !key.endsWith("_url")),
      )
      .map(([key, item]) => [key, compactRaw(item)]),
  );
}

function requireApiPath(obj: JsonRecord): string {
  const path = requireString(obj, "path");

  if (!API_PATH_PATTERN.test(path) || path.startsWith("//") || path.split("/").includes("..")) {
    throw new Error(
      'Expected "path" to be an API path like /repos/owner/name/pulls, without a host or query string',
    );
  }

  return path;
}

function withSecret(
  execute: (obj: JsonRecord, ctx: ModuleContext) => Promise<ModuleToolResult>,
): (params: unknown, ctx: ModuleContext) => Promise<ModuleToolResult> {
  return async (params, ctx) =>
    (await ctx.hasSecret(SECRET_KEY)) ? execute(asObject(params), ctx) : missingSecretResult();
}

export default {
  name: "github",
  description:
    "GitHub issues, pull requests, checks, and Actions logs through api.github.com, using a token the agent never sees.",
  requiredSecrets: [SECRET_KEY],
  tools: [
    {
      name: "list_issues",
      description:
        "List issues in a repository (pull requests excluded), newest activity first. Pass `search` to use GitHub search qualifiers instead of the filters.",
      parameters: {
        type: "object",
        properties: {
          repo: repoProperty,
          state: { type: "string", enum: ["open", "closed", "all"], description: "Default open." },
          labels: { type: "string", description: "Comma-separated label names." },
          assignee: { type: "string", description: "Login, `none`, or `*`." },
          search: {
            type: "string",
            description: "Search qualifiers, for example `is:open label:bug author:octocat`.",
          },
          limit: { type: "number", description: "1-100, default 30." },
        },
        required: ["repo"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const limit = optionalInt(obj, "limit", 1, 100) ?? 30;
        const search = optionalString(obj, "search");

        if (search !== undefined) {
          return searchIssues(ctx, repo, "issue", search, limit);
        }

        const issues = records(
          await github(ctx, "GET", repoPath(repo, "/issues"), {
            query: {
              state: oneOf(obj, "state", ["open", "closed", "all"]),
              labels: optionalString(obj, "labels"),
              assignee: optionalString(obj, "assignee"),
              sort: "updated",
              per_page: limit,
            },
          }),
        );

        return cappedJson(
          issues.filter((issue) => issue.pull_request === undefined).map(issueSummary),
        );
      }),
    },
    {
      name: "get_issue",
      description: "Get an issue or pull request conversation: body, labels, and recent comments.",
      parameters: {
        type: "object",
        properties: {
          repo: repoProperty,
          number: numberProperty,
          commentLimit: {
            type: "number",
            description: `Most recent comments to include, 0-100, default ${DEFAULT_COMMENT_LIMIT}.`,
          },
        },
        required: ["repo", "number"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const number = requirePositiveInt(obj, "number");
        const commentLimit = optionalInt(obj, "commentLimit", 0, 100) ?? DEFAULT_COMMENT_LIMIT;
        const [issue, comments] = await Promise.all([
          github(ctx, "GET", repoPath(repo, `/issues/${number}`)).then(asObject),
          recentComments(ctx, repo, number, commentLimit),
        ]);

        return cappedJson({
          ...issueSummary(issue),
          isPullRequest: issue.pull_request !== undefined,
          body: clip(issue.body, MAX_BODY_CHARS),
          recentComments: comments,
        });
      }),
    },
    {
      name: "list_prs",
      description:
        "List pull requests in a repository. Pass `search` to use GitHub search qualifiers instead of the filters.",
      parameters: {
        type: "object",
        properties: {
          repo: repoProperty,
          state: { type: "string", enum: ["open", "closed", "all"], description: "Default open." },
          base: { type: "string", description: "Base branch name." },
          head: { type: "string", description: "Head as owner:branch." },
          search: {
            type: "string",
            description: "Search qualifiers, for example `is:open review-requested:@me`.",
          },
          limit: { type: "number", description: "1-100, default 30." },
        },
        required: ["repo"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const limit = optionalInt(obj, "limit", 1, 100) ?? 30;
        const search = optionalString(obj, "search");

        if (search !== undefined) {
          return searchIssues(ctx, repo, "pr", search, limit);
        }

        const prs = records(
          await github(ctx, "GET", repoPath(repo, "/pulls"), {
            query: {
              state: oneOf(obj, "state", ["open", "closed", "all"]),
              base: optionalString(obj, "base"),
              head: optionalString(obj, "head"),
              sort: "updated",
              direction: "desc",
              per_page: limit,
            },
          }),
        );

        return cappedJson(prs.map(prSummary));
      }),
    },
    {
      name: "get_pr",
      description:
        "Get a pull request with its description, merge state, diff stats, reviews, inline review comments, and recent conversation comments.",
      parameters: {
        type: "object",
        properties: {
          repo: repoProperty,
          number: numberProperty,
          commentLimit: {
            type: "number",
            description: `Most recent comments of each kind to include, 0-100, default ${DEFAULT_COMMENT_LIMIT}.`,
          },
        },
        required: ["repo", "number"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const number = requirePositiveInt(obj, "number");
        const commentLimit = optionalInt(obj, "commentLimit", 0, 100) ?? DEFAULT_COMMENT_LIMIT;
        const [pr, reviews, reviewComments, comments] = await Promise.all([
          github(ctx, "GET", repoPath(repo, `/pulls/${number}`)).then(asObject),
          github(ctx, "GET", repoPath(repo, `/pulls/${number}/reviews`), {
            query: { per_page: 100 },
          }).then(records),
          commentLimit === 0
            ? Promise.resolve([])
            : github(ctx, "GET", repoPath(repo, `/pulls/${number}/comments`), {
                query: { per_page: 100 },
              }).then(records),
          recentComments(ctx, repo, number, commentLimit),
        ]);
        const head = isRecord(pr.head) ? pr.head : {};

        return cappedJson({
          ...prSummary(pr),
          headSha: head.sha,
          mergeable: pr.mergeable,
          mergeableState: pr.mergeable_state,
          additions: pr.additions,
          deletions: pr.deletions,
          changedFiles: pr.changed_files,
          requestedReviewers: records(pr.requested_reviewers).map(login),
          body: clip(pr.body, MAX_BODY_CHARS),
          reviews: reviews
            .filter((review) => review.state !== "PENDING")
            .map((review) => ({
              author: login(review.user),
              state: review.state,
              submittedAt: review.submitted_at,
              body: clip(review.body, MAX_COMMENT_CHARS),
            })),
          reviewComments: reviewComments.slice(-commentLimit).map((comment) => ({
            author: login(comment.user),
            path: comment.path,
            line: comment.line ?? comment.original_line,
            body: clip(comment.body, MAX_COMMENT_CHARS),
            url: comment.html_url,
          })),
          recentComments: comments,
        });
      }),
    },
    {
      name: "pr_checks",
      description:
        "Summarize CI for a pull request's head commit: overall state plus each check run and commit status. Pass a failing check's checkRunId or workflowRunId to failed_logs.",
      parameters: {
        type: "object",
        properties: { repo: repoProperty, number: numberProperty },
        required: ["repo", "number"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const number = requirePositiveInt(obj, "number");
        const pr = asObject(await github(ctx, "GET", repoPath(repo, `/pulls/${number}`)));
        const sha = str(asObject(pr.head).sha);

        if (sha === undefined) {
          throw new Error(`Pull request ${repo}#${number} has no head commit`);
        }

        const [checkRuns, combined] = await Promise.all([
          github(ctx, "GET", repoPath(repo, `/commits/${sha}/check-runs`), {
            query: { per_page: 100, filter: "latest" },
          }).then((value) => records(asObject(value).check_runs)),
          github(ctx, "GET", repoPath(repo, `/commits/${sha}/status`)).then(asObject),
        ]);

        return cappedJson({
          number,
          headSha: sha,
          ...summarizeChecks(checkRuns, records(combined.statuses)),
        });
      }),
    },
    {
      name: "failed_logs",
      description:
        "Summarize why CI failed. Pass workflowRunId for every failed job in a GitHub Actions run, or checkRunId for one check. Returns failed steps, annotations, `##[error]` lines, and the log tail.",
      parameters: {
        type: "object",
        properties: {
          repo: repoProperty,
          workflowRunId: { type: "number", description: "GitHub Actions workflow run ID." },
          checkRunId: {
            type: "number",
            description: "Check run ID (for Actions, the job ID).",
          },
          tailLines: {
            type: "number",
            description: `Log lines to keep from the end of each failed job, 1-400, default ${DEFAULT_LOG_LINES}.`,
          },
        },
        required: ["repo"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const tailLines = optionalInt(obj, "tailLines", 1, 400) ?? DEFAULT_LOG_LINES;

        if (obj.workflowRunId !== undefined) {
          return failedLogsForRun(ctx, repo, requirePositiveInt(obj, "workflowRunId"), tailLines);
        }

        if (obj.checkRunId !== undefined) {
          return failedLogsForCheckRun(ctx, repo, requirePositiveInt(obj, "checkRunId"), tailLines);
        }

        throw new Error('Pass "workflowRunId" or "checkRunId"');
      }),
    },
    {
      name: "create_pr",
      description:
        "Open a pull request from an existing pushed branch. Defaults base to the repository's default branch.",
      parameters: {
        type: "object",
        properties: {
          repo: repoProperty,
          title: { type: "string" },
          body: { type: "string" },
          head: {
            type: "string",
            description: "Branch with the changes, or owner:branch for a fork.",
          },
          base: { type: "string", description: "Branch to merge into." },
          draft: { type: "boolean" },
        },
        required: ["repo", "title", "body", "head"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const title = requireString(obj, "title");
        const body = typeof obj.body === "string" ? obj.body : requireString(obj, "body");
        const head = requireString(obj, "head");
        const base =
          optionalString(obj, "base") ??
          str(asObject(await github(ctx, "GET", repoPath(repo))).default_branch);

        if (base === undefined) {
          throw new Error(`Could not read the default branch of ${repo}; pass "base"`);
        }

        const pr = asObject(
          await github(ctx, "POST", repoPath(repo, "/pulls"), {
            body: { title, body, head, base, draft: optionalBoolean(obj, "draft") ?? false },
          }),
        );

        return cappedJson(prSummary(pr));
      }),
    },
    {
      name: "comment",
      description: "Add a comment to an issue or pull request conversation.",
      parameters: {
        type: "object",
        properties: {
          repo: repoProperty,
          number: numberProperty,
          body: { type: "string", description: "Markdown comment body." },
        },
        required: ["repo", "number", "body"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const repo = requireRepo(obj);
        const number = requirePositiveInt(obj, "number");
        const comment = asObject(
          await github(ctx, "POST", repoPath(repo, `/issues/${number}/comments`), {
            body: { body: requireString(obj, "body") },
          }),
        );

        return cappedJson({ id: comment.id, url: comment.html_url });
      }),
    },
    {
      name: "api",
      description:
        "Call any GitHub REST endpoint (or POST /graphql) on api.github.com with GET or POST, for jobs the other tools do not cover. The token's fine-grained permissions decide what succeeds. Responses drop API-link fields unless `full` is true.",
      parameters: {
        type: "object",
        properties: {
          method: { type: "string", enum: ["GET", "POST"], description: "Default GET." },
          path: {
            type: "string",
            description: "API path such as /repos/owner/name/releases, without a query string.",
          },
          query: {
            type: "object",
            description: "Query parameters as string or number values.",
          },
          body: { type: "object", description: "JSON body for POST." },
          full: { type: "boolean", description: "Return the response without compaction." },
        },
        required: ["path"],
        additionalProperties: false,
      },
      execute: withSecret(async (obj, ctx) => {
        const method = oneOf(obj, "method", ["GET", "POST"]) ?? "GET";
        const path = requireApiPath(obj);

        if (method === "GET" && obj.body !== undefined) {
          throw new Error('"body" is only allowed with POST');
        }

        if (obj.body !== undefined && !isRecord(obj.body)) {
          throw new Error('Expected "body" to be a JSON object');
        }

        const result = await github(ctx, method, path, {
          query: stringQuery(obj.query),
          body: obj.body,
        });

        return cappedJson(optionalBoolean(obj, "full") === true ? result : compactRaw(result));
      }),
    },
  ],
} satisfies TetherboxModule;
