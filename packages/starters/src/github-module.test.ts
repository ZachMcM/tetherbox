import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  botIdSchema,
  tetherboxModuleSchema,
  type ModuleContext,
  type ModuleToolResult,
} from "@tetherbox/core";
import githubModule from "../templates/modules/github/index.ts";
import { getStarter } from "./index.ts";

interface RecordedRequest {
  secretKey: string;
  method: string;
  url: URL;
  headers: Headers;
  redirect: RequestInit["redirect"];
  body: unknown;
}

type Route = (request: RecordedRequest) => Response;

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status });
}

function stubContext(routes: Record<string, Route>, { hasSecret = true } = {}) {
  const requests: RecordedRequest[] = [];
  const ctx: ModuleContext = {
    botId: botIdSchema.parse("work"),
    config: {},
    async hasSecret() {
      return hasSecret;
    },
    async fetchWithSecret(secretKey, url, init) {
      const target = new URL(url);
      const request: RecordedRequest = {
        secretKey,
        method: init?.method ?? "GET",
        url: target,
        headers: new Headers(init?.headers),
        redirect: init?.redirect,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      };

      requests.push(request);

      const route = routes[`${request.method} ${target.pathname}`];

      return route === undefined ? json({ message: "Not Found" }, 404) : route(request);
    },
  };

  return { ctx, requests };
}

function tool(name: string) {
  const found = githubModule.tools.find((item) => item.name === name);

  assert.ok(found, `missing tool ${name}`);

  return found;
}

function jsonValue(result: ModuleToolResult): unknown {
  assert.equal(result.kind, "json");

  return result.kind === "json" ? result.value : undefined;
}

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("the GitHub starter pins its token to api.github.com with bearer injection", () => {
  const starter = getStarter("github");

  assert.ok(starter !== undefined && starter.kind === "module");
  assert.deepEqual(starter.secrets, [
    {
      kind: "fixed",
      key: "GITHUB_TOKEN",
      binding: { kind: "proxy", domains: ["api.github.com"], inject: { kind: "bearer" } },
    },
  ]);
  assert.deepEqual(
    githubModule.requiredSecrets,
    starter.secrets.map((secret) => secret.key),
  );
  assert.match(starter.setupNote ?? "", /github\.com\/settings\/personal-access-tokens\/new/);
});

test("the gh starter warns that its login is readable by agent runs", () => {
  const starter = getStarter("gh");

  assert.ok(starter !== undefined && starter.kind === "skill");
  assert.match(starter.description ?? "", /readable by agent runs/);
});

test("the module passes the module contract", () => {
  assert.doesNotThrow(() => tetherboxModuleSchema.parse(githubModule));
});

test("tools ask for setup when the token is missing", async () => {
  const { ctx, requests } = stubContext({}, { hasSecret: false });
  const result = await tool("list_issues").execute({ repo: "octo/app" }, ctx);

  assert.deepEqual(result, {
    kind: "text",
    text: "Missing GITHUB_TOKEN. Call request_setup for module/github.",
  });
  assert.equal(requests.length, 0);
});

test("list_issues drops pull requests and returns compact issues", async () => {
  const { ctx, requests } = stubContext({
    "GET /repos/octo/app/issues": () =>
      json([
        {
          number: 1,
          title: "Bug",
          state: "open",
          user: { login: "ada", avatar_url: "https://example.test/a.png" },
          labels: [{ name: "bug" }],
          assignees: [],
          comments: 2,
          updated_at: "2026-01-01T00:00:00Z",
          html_url: "https://github.com/octo/app/issues/1",
        },
        { number: 2, title: "PR", pull_request: {} },
      ]),
  });
  const value = jsonValue(
    await tool("list_issues").execute({ repo: "octo/app", labels: "bug", limit: 5 }, ctx),
  );

  assert.deepEqual(value, [
    {
      number: 1,
      title: "Bug",
      state: "open",
      author: "ada",
      labels: ["bug"],
      assignees: [],
      comments: 2,
      updatedAt: "2026-01-01T00:00:00Z",
      url: "https://github.com/octo/app/issues/1",
    },
  ]);

  const [request] = requests;

  assert.ok(request);
  assert.equal(request.secretKey, "GITHUB_TOKEN");
  assert.equal(request.url.origin, "https://api.github.com");
  assert.equal(request.url.searchParams.get("labels"), "bug");
  assert.equal(request.url.searchParams.get("per_page"), "5");
  assert.equal(request.headers.get("accept"), "application/vnd.github+json");
  assert.equal(request.headers.get("authorization"), null);
});

test("get_issue returns the body and the most recent comments", async () => {
  const { ctx } = stubContext({
    "GET /repos/octo/app/issues/7": () =>
      json({ number: 7, title: "Crash", state: "open", body: "Steps", user: { login: "ada" } }),
    "GET /repos/octo/app/issues/7/comments": () =>
      json([
        { user: { login: "a" }, body: "first", created_at: "t1" },
        { user: { login: "b" }, body: "second", created_at: "t2" },
      ]),
  });
  const value = jsonValue(
    await tool("get_issue").execute({ repo: "octo/app", number: 7, commentLimit: 1 }, ctx),
  );

  assert.ok(typeof value === "object" && value !== null);
  assert.equal("body" in value && value.body, "Steps");
  assert.deepEqual("recentComments" in value && value.recentComments, [
    { author: "b", createdAt: "t2", body: "second", url: undefined },
  ]);
});

test("pr_checks reports failing checks with ids for failed_logs", async () => {
  const { ctx } = stubContext({
    "GET /repos/octo/app/pulls/3": () => json({ number: 3, head: { sha: "abc123" } }),
    "GET /repos/octo/app/commits/abc123/check-runs": () =>
      json({
        check_runs: [
          {
            id: 55,
            name: "test",
            status: "completed",
            conclusion: "failure",
            details_url: "https://github.com/octo/app/actions/runs/900/job/55",
            html_url: "https://github.com/octo/app/runs/55",
          },
          { id: 56, name: "lint", status: "in_progress", conclusion: null },
        ],
      }),
    "GET /repos/octo/app/commits/abc123/status": () =>
      json({ statuses: [{ context: "deploy", state: "success", target_url: null }] }),
  });
  const value = jsonValue(await tool("pr_checks").execute({ repo: "octo/app", number: 3 }, ctx));

  assert.deepEqual(value, {
    number: 3,
    headSha: "abc123",
    state: "failing",
    counts: { total: 3, failing: 1, pending: 1 },
    checks: [
      {
        name: "test",
        status: "completed",
        conclusion: "failure",
        checkRunId: 55,
        workflowRunId: 900,
        url: "https://github.com/octo/app/runs/55",
      },
      {
        name: "lint",
        status: "in_progress",
        conclusion: undefined,
        checkRunId: 56,
        workflowRunId: undefined,
        url: undefined,
      },
      {
        name: "deploy",
        status: "completed",
        conclusion: "success",
        description: undefined,
        url: undefined,
      },
    ],
  });
});

test("failed_logs follows the log redirect without the token and summarizes the failure", async () => {
  const downloads: { url: string; init: RequestInit | undefined }[] = [];

  globalThis.fetch = async (input, init) => {
    downloads.push({ url: String(input), init });

    return new Response(
      [
        "2026-01-01T00:00:00.0000000Z ##[group]Run pnpm test",
        "2026-01-01T00:00:01.0000000Z \u001b[31mnot ok 1 - adds\u001b[0m",
        "2026-01-01T00:00:02.0000000Z ##[error]Process completed with exit code 1.",
        "",
      ].join("\n"),
    );
  };

  const { ctx, requests } = stubContext({
    "GET /repos/octo/app/actions/runs/900": () =>
      json({ name: "CI", status: "completed", conclusion: "failure", head_branch: "main" }),
    "GET /repos/octo/app/actions/runs/900/jobs": () =>
      json({
        jobs: [
          { id: 55, name: "ok", conclusion: "success", steps: [] },
          {
            id: 56,
            name: "test",
            conclusion: "failure",
            html_url: "https://github.com/octo/app/actions/runs/900/job/56",
            steps: [
              { name: "Install", conclusion: "success" },
              { name: "Test", conclusion: "failure" },
            ],
          },
        ],
      }),
    "GET /repos/octo/app/check-runs/56/annotations": () =>
      json([
        { annotation_level: "notice", message: "skip" },
        { annotation_level: "failure", path: "src/add.ts", start_line: 4, message: "boom" },
      ]),
    "GET /repos/octo/app/actions/jobs/56/logs": () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://logs.example.test/job-56?sig=short-lived" },
      }),
  });
  const value = jsonValue(
    await tool("failed_logs").execute({ repo: "octo/app", workflowRunId: 900, tailLines: 2 }, ctx),
  );

  assert.deepEqual(value, {
    runId: 900,
    name: "CI",
    status: "completed",
    conclusion: "failure",
    headBranch: "main",
    headSha: undefined,
    url: undefined,
    failedJobs: [
      {
        jobId: 56,
        name: "test",
        conclusion: "failure",
        url: "https://github.com/octo/app/actions/runs/900/job/56",
        failedSteps: ["Test"],
        annotations: [{ level: "failure", path: "src/add.ts", line: 4, message: "boom" }],
        log: {
          errors: ["##[error]Process completed with exit code 1."],
          tail: "not ok 1 - adds\n##[error]Process completed with exit code 1.",
        },
      },
    ],
    omittedFailedJobs: 0,
  });

  const logRequest = requests.find((request) => request.url.pathname.endsWith("/logs"));

  assert.equal(logRequest?.redirect, "manual");
  assert.deepEqual(downloads, [
    { url: "https://logs.example.test/job-56?sig=short-lived", init: undefined },
  ]);
});

test("create_pr defaults base to the repository's default branch", async () => {
  const { ctx, requests } = stubContext({
    "GET /repos/octo/app": () => json({ default_branch: "trunk" }),
    "POST /repos/octo/app/pulls": ({ body }) =>
      json(
        {
          number: 9,
          title: "Fix",
          state: "open",
          draft: false,
          user: { login: "ada" },
          head: { ref: "fix" },
          base: { ref: "trunk" },
          html_url: "https://github.com/octo/app/pull/9",
          echoed: body,
        },
        201,
      ),
  });
  const value = jsonValue(
    await tool("create_pr").execute({ repo: "octo/app", title: "Fix", body: "", head: "fix" }, ctx),
  );

  assert.ok(typeof value === "object" && value !== null && "url" in value);
  assert.equal(value.url, "https://github.com/octo/app/pull/9");
  assert.deepEqual(requests.at(-1)?.body, {
    title: "Fix",
    body: "",
    head: "fix",
    base: "trunk",
    draft: false,
  });
});

test("comment posts to the issue comments endpoint", async () => {
  const { ctx, requests } = stubContext({
    "POST /repos/octo/app/issues/4/comments": () =>
      json({ id: 1, html_url: "https://github.com/octo/app/issues/4#issuecomment-1" }, 201),
  });
  const value = jsonValue(
    await tool("comment").execute({ repo: "octo/app", number: 4, body: "LGTM" }, ctx),
  );

  assert.deepEqual(value, { id: 1, url: "https://github.com/octo/app/issues/4#issuecomment-1" });
  assert.deepEqual(requests[0]?.body, { body: "LGTM" });
});

test("api stays on api.github.com and compacts link fields", async () => {
  const { ctx, requests } = stubContext({
    "GET /repos/octo/app/releases": () =>
      json([
        {
          tag_name: "v1",
          node_id: "R_1",
          url: "https://api.github.com/x",
          assets_url: "https://api.github.com/y",
          html_url: "https://github.com/octo/app/releases/v1",
        },
      ]),
  });
  const value = jsonValue(
    await tool("api").execute({ path: "/repos/octo/app/releases", query: { per_page: 1 } }, ctx),
  );

  assert.deepEqual(value, [
    {
      tag_name: "v1",
      url: "https://api.github.com/x",
      html_url: "https://github.com/octo/app/releases/v1",
    },
  ]);
  assert.equal(requests[0]?.url.href, "https://api.github.com/repos/octo/app/releases?per_page=1");

  for (const path of [
    "https://evil.example/repos",
    "//evil.example/repos",
    "/repos/../user",
    "/repos?x=1",
    "repos/octo/app",
  ]) {
    await assert.rejects(tool("api").execute({ path }, ctx), /Expected "path"/);
  }

  await assert.rejects(
    tool("api").execute({ method: "DELETE", path: "/repos/octo/app" }, ctx),
    /one of GET, POST/,
  );
  assert.equal(requests.length, 1);
});

test("API errors explain missing token access", async () => {
  const { ctx } = stubContext({
    "GET /repos/octo/private/issues/1": () => json({ message: "Not Found" }, 404),
  });

  await assert.rejects(
    tool("get_issue").execute({ repo: "octo/private", number: 1, commentLimit: 0 }, ctx),
    /GitHub API returned 404.*may lack access/s,
  );
});
