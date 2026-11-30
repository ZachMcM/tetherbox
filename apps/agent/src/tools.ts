import { realpath, stat } from "node:fs/promises";
import { basename, relative, resolve, sep } from "node:path";
import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  ARTIFACT_FILE_EXTENSIONS,
  ASK_QUESTIONNAIRE_TOOL_NAME,
  askQuestionnaireArgsSchema,
  displayFileArgsSchema,
  inferArtifactKindFromPath,
  inferFileKindFromPath,
  normalizeProfileRelativePath,
  oauthPresetIds,
  parseRenderUiArgs,
  PRESENT_ARTIFACT_TOOL_NAME,
  profileLayout,
  RENDER_UI_TOOL_NAME,
  REQUEST_AUTH_TOOL_NAME,
  requestAuthArgsSchema,
  SHOW_FILE_TOOL_NAME,
  SHOWABLE_FILE_EXTENSIONS,
  TETHERBOX_UI_COMPONENT_NAMES,
  type AuthRequest,
  type InternalClient,
  type ModuleContext,
} from "@tetherbox/core";
import { Type } from "typebox";
import { createPdfAwareReadTool } from "./read-tool.ts";
import { fetchWebPage } from "./web-fetch.ts";

const SLUG_PATTERN = "^[a-z0-9][a-z0-9-]{0,62}$";
const SECRET_KEY_PATTERN = "^[A-Z][A-Z0-9_]{0,127}$";
const MAX_PROXY_BODY_CHARS = 32 * 1024;

async function failure(response: Response, action: string): Promise<Error> {
  return new Error(`${action} failed with ${response.status}: ${await response.text()}`);
}

function text(value: string) {
  return { content: [{ type: "text" as const, text: value }], details: {} };
}

function json(value: unknown) {
  return text(JSON.stringify(value, null, 2));
}

function createProfileTools(
  client: InternalClient,
  fetchWithSecret: ModuleContext["fetchWithSecret"],
): ToolDefinition[] {
  const checkSecret = defineTool({
    name: "check_secret",
    label: "Check secret",
    description:
      "Report whether a secret key (such as LINEAR_API_KEY or GOOGLE_CALENDAR_OAUTH) is stored and its binding kind, without revealing its value. Never ask for a secret value in chat.",
    parameters: Type.Object({ key: Type.String({ pattern: SECRET_KEY_PATTERN }) }),
    async execute(_toolCallId, params) {
      const response = await client.rpc.secrets[":key"].$get({ param: { key: params.key } });

      if (!response.ok) {
        throw await failure(response, "check_secret");
      }

      const result = await response.json();

      return text(
        result.exists ? `${params.key} is set (${result.kind}).` : `${params.key} is not set.`,
      );
    },
  });
  const proxyFetch = defineTool({
    name: "fetch_with_secret",
    label: "Fetch with secret",
    description:
      "Send an HTTPS request through the daemon's domain-pinned secret proxy, injecting the named proxy-bound secret without exposing its value. Use this to probe APIs while reverse-engineering or testing an integration before writing a module.",
    parameters: Type.Object({
      secretKey: Type.String({ pattern: SECRET_KEY_PATTERN }),
      url: Type.String({ minLength: 1 }),
      method: Type.Optional(
        Type.Union([
          Type.Literal("GET"),
          Type.Literal("POST"),
          Type.Literal("PUT"),
          Type.Literal("PATCH"),
          Type.Literal("DELETE"),
          Type.Literal("HEAD"),
        ]),
      ),
      headers: Type.Optional(Type.Record(Type.String(), Type.String())),
      body: Type.Optional(Type.String()),
    }),
    async execute(_toolCallId, params) {
      const response = await fetchWithSecret(params.secretKey, params.url, {
        method: params.method ?? "GET",
        ...(params.headers !== undefined ? { headers: params.headers } : {}),
        ...(params.body !== undefined ? { body: params.body } : {}),
      });
      const rawBody = await response.text();
      const truncated = rawBody.length > MAX_PROXY_BODY_CHARS;
      const body = truncated ? rawBody.slice(0, MAX_PROXY_BODY_CHARS) : rawBody;

      return json({
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body,
        ...(truncated ? { truncated: true } : {}),
      });
    },
  });
  const validateProfile = defineTool({
    name: "validate_profile",
    label: "Validate profile",
    description:
      "Check profile.json, skill and module integration manifests, and cron and webhook definitions against the daemon's schemas. Run this after editing those files. Changes take effect when this turn ends.",
    parameters: Type.Object({}),
    async execute() {
      const response = await client.rpc.profile.validate.$post();

      if (!response.ok) {
        throw await failure(response, "validate_profile");
      }

      const result = await response.json();

      return result.ok ? text("Profile is valid.") : json(result.issues);
    },
  });

  return [checkSecret, proxyFetch, validateProfile];
}

function describeAuthRequest(request: AuthRequest): string {
  switch (request.kind) {
    case "value":
      return request.binding.kind === "proxy"
        ? `${request.key} pinned to ${request.binding.domains.join(", ")}`
        : `${request.key} for the daemon`;
    case "oauth":
      return `the ${request.preset} OAuth connection`;
    case "cli-login":
      return `the ${request.integration} CLI setup`;
    case "mcp":
      return `the ${request.server} MCP server sign-in`;
    case "browser-login":
      return `signing in at ${new URL(request.url).host} in this profile's browser`;
    default: {
      const exhaustive: never = request;

      return exhaustive;
    }
  }
}

function createAuthTools(): ToolDefinition[] {
  const requestAuth = defineTool({
    name: REQUEST_AUTH_TOOL_NAME,
    label: "Request auth",
    description:
      "Show the user a setup card in chat. Use kind `value` for an API key, token, cookie, or webhook signing secret: bind it as `proxy` (pinned to the narrowest API hostnames, for `fetch_with_secret` and modules) or `daemon` (read only by the daemon, such as a webhook `hmac-sha256` secret). Use `oauth` to connect a built-in OAuth preset, `mcp` to sign in to a remote MCP server in this profile's `mcp/<server>.json`, or `cli-login` to install or sign in to an integration's CLI. Use `browser-login` when a site in this profile's browser needs the user to sign in, approve a consent screen, or solve a CAPTCHA: the card shows a live view of the browser opened at `url`, and the login stays in the browser for later turns. Call `check_secret` first for secret values and only request what is missing. The value never reaches you. After calling it, end your turn; the user's next message says when setup is done.",
    exposure: "model-only",
    parameters: Type.Object({
      reason: Type.String({
        minLength: 1,
        maxLength: 500,
        description: "One sentence shown on the card saying what this is for.",
      }),
      request: Type.Union([
        Type.Object({
          kind: Type.Literal("value"),
          key: Type.String({ pattern: SECRET_KEY_PATTERN }),
          binding: Type.Union([
            Type.Object({
              kind: Type.Literal("proxy"),
              domains: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
              inject: Type.Union([
                Type.Object({ kind: Type.Literal("bearer") }),
                Type.Object({ kind: Type.Literal("header"), name: Type.String({ minLength: 1 }) }),
                Type.Object({ kind: Type.Literal("query"), name: Type.String({ minLength: 1 }) }),
              ]),
            }),
            Type.Object({ kind: Type.Literal("daemon") }),
          ]),
        }),
        Type.Object({
          kind: Type.Literal("oauth"),
          preset: Type.Union(oauthPresetIds.map((id) => Type.Literal(id))),
        }),
        Type.Object({
          kind: Type.Literal("mcp"),
          server: Type.String({ pattern: SLUG_PATTERN }),
        }),
        Type.Object({
          kind: Type.Literal("cli-login"),
          integration: Type.String({ pattern: SLUG_PATTERN }),
        }),
        Type.Object({
          kind: Type.Literal("browser-login"),
          url: Type.String({
            minLength: 1,
            description: "The http or https page where the user should sign in.",
          }),
        }),
      ]),
    }),
    async execute(_toolCallId, params) {
      const parsed = requestAuthArgsSchema.safeParse(params);

      if (!parsed.success) {
        throw new Error(`request_auth: ${parsed.error.message}`);
      }

      return text(
        `Showing the user a setup card for ${describeAuthRequest(parsed.data.request)}. End your turn now; their next message will say when it is done.`,
      );
    },
  });

  return [requestAuth];
}

function createQuestionnaireTools(): ToolDefinition[] {
  const questionFields = {
    id: Type.String({ minLength: 1, maxLength: 64 }),
    title: Type.String({ minLength: 1, maxLength: 300 }),
    description: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
    required: Type.Optional(Type.Boolean()),
  };
  const choiceFields = {
    ...questionFields,
    options: Type.Array(
      Type.Object({
        value: Type.String({ minLength: 1, maxLength: 120 }),
        label: Type.String({ minLength: 1, maxLength: 200 }),
        description: Type.Optional(Type.String({ minLength: 1, maxLength: 400 })),
      }),
      { minItems: 1, maxItems: 20 },
    ),
    allowOther: Type.Optional(Type.Boolean()),
    otherPlaceholder: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  };

  const askQuestionnaire = defineTool({
    name: ASK_QUESTIONNAIRE_TOOL_NAME,
    label: "Ask questionnaire",
    description:
      "Show the user an interactive questionnaire inline in chat to gather structured answers (single choice, multiple choice, or freeform text). Use this when you need clarifying choices or structured input before proceeding. After calling it, end your turn; the user's next message will contain their answers.",
    exposure: "model-only",
    parameters: Type.Object({
      title: Type.Optional(
        Type.String({
          minLength: 1,
          maxLength: 200,
          description: "Optional heading shown above the questionnaire.",
        }),
      ),
      questions: Type.Array(
        Type.Union([
          Type.Object({ kind: Type.Literal("single"), ...choiceFields }),
          Type.Object({ kind: Type.Literal("multiple"), ...choiceFields }),
          Type.Object({
            kind: Type.Literal("text"),
            ...questionFields,
            placeholder: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
          }),
        ]),
        { minItems: 1, maxItems: 12 },
      ),
    }),
    async execute(_toolCallId, params) {
      const parsed = askQuestionnaireArgsSchema.safeParse(params);

      if (!parsed.success) {
        throw new Error(`ask_questionnaire: ${parsed.error.message}`);
      }

      const count = parsed.data.questions.length;

      return text(
        `Showing the user a questionnaire with ${count} ${count === 1 ? "question" : "questions"}. End your turn now; their next message will contain their answers.`,
      );
    },
  });

  return [askQuestionnaire];
}

function createPollTools(client: InternalClient): ToolDefinition[] {
  const registerPollJob = defineTool({
    name: "register_poll_job",
    label: "Register poll job",
    description:
      "Use when you started work outside this turn that finishes later (a coding agent session, CI run, deploy, or review) and need to act on the result. The daemon runs `command` in this profile directory every intervalSeconds (30s timeout). Its first stdout line must be `running`, `done`, or `failed`, followed by any details; wrap tools that print something else with `sh -c`. On `done` or `failed`, or when a `running` check's output stays the same for stallAfterSeconds, a new turn starts in this session with `prompt`, the status, and the output. Include a detail that changes as the work progresses, such as the latest step or log line, and never a timestamp. Output without a valid status line counts as no progress, so a broken check ends as stalled. Registering an existing name replaces it. For recurring schedules, write a cron file instead.",
    parameters: Type.Object({
      name: Type.String({ pattern: SLUG_PATTERN }),
      command: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
      intervalSeconds: Type.Integer({ minimum: 10, maximum: 86_400 }),
      stallAfterSeconds: Type.Integer({ minimum: 1 }),
      prompt: Type.String({ minLength: 1 }),
    }),
    async execute(_toolCallId, params) {
      const [program, ...args] = params.command;

      if (program === undefined) {
        throw new Error("command needs at least a program name");
      }

      const response = await client.rpc["poll-jobs"].$post({
        json: {
          name: params.name,
          check: { command: [program, ...args] },
          intervalSeconds: params.intervalSeconds,
          stallAfterSeconds: params.stallAfterSeconds,
          prompt: params.prompt,
        },
      });

      if (!response.ok) {
        throw await failure(response, "register_poll_job");
      }

      return json(await response.json());
    },
  });
  const listPollJobs = defineTool({
    name: "list_poll_jobs",
    label: "List poll jobs",
    description: "List this profile's active poll jobs.",
    parameters: Type.Object({}),
    async execute() {
      const response = await client.rpc["poll-jobs"].$get();

      if (!response.ok) {
        throw await failure(response, "list_poll_jobs");
      }

      return json((await response.json()).jobs);
    },
  });
  const cancelPollJob = defineTool({
    name: "cancel_poll_job",
    label: "Cancel poll job",
    description: "Stop watching a poll job by name.",
    parameters: Type.Object({ name: Type.String({ pattern: SLUG_PATTERN }) }),
    async execute(_toolCallId, params) {
      const response = await client.rpc["poll-jobs"][":name"].$delete({
        param: { name: params.name },
      });

      if (!response.ok) {
        throw await failure(response, "cancel_poll_job");
      }

      const { cancelled } = await response.json();

      return text(cancelled ? `Cancelled ${params.name}.` : `No poll job named ${params.name}.`);
    },
  });

  return [registerPollJob, listPollJobs, cancelPollJob];
}

function createIntegrationTools(client: InternalClient): ToolDefinition[] {
  const listIntegrations = defineTool({
    name: "list_integrations",
    label: "List integrations",
    description:
      "List built-in integrations and the skills, modules, cron jobs, and webhooks written in other profiles, with whether this profile already has each.",
    parameters: Type.Object({}),
    async execute() {
      const response = await client.rpc.integrations.$get();

      if (!response.ok) {
        throw await failure(response, "list_integrations");
      }

      return json((await response.json()).integrations);
    },
  });
  const copyIntegration = defineTool({
    name: "copy_integration",
    label: "Copy integration",
    description:
      "Copy a skill, module, cron job, or webhook from another profile into this one. Cron copies start fresh sessions. To add a built-in integration, call enable_integration.",
    parameters: Type.Object({ integrationId: Type.String({ minLength: 1 }) }),
    async execute(_toolCallId, params) {
      const response = await client.rpc.integrations.copy.$post({
        json: { integrationId: params.integrationId },
      });

      if (!response.ok) {
        throw await failure(response, "copy_integration");
      }

      const { integration } = await response.json();

      switch (integration.kind) {
        case "skill":
        case "module":
          return text(
            `Copied ${integration.name} to ${integration.path}. It loads at the start of the next turn, so it is not available in this one.`,
          );
        case "cron":
          return text(
            `Copied ${integration.name} to ${integration.path}. The daemon schedules it when this turn ends, and each run starts a new session in this profile.`,
          );
        case "webhook":
          return text(
            `Copied ${integration.name} to ${integration.path}. Point the sending service at ${integration.url} on the daemon's public URL.`,
          );
        default: {
          const exhaustive: never = integration;

          return exhaustive;
        }
      }
    },
  });
  const enableIntegration = defineTool({
    name: "enable_integration",
    label: "Enable integration",
    description:
      "Enable a built-in integration in this profile. If config fields are missing or invalid, the result gives you prompts to ask the user before calling again. Once enabled, the result describes its secret bindings, OAuth preset, MCP server (sign in with request_auth kind `mcp`), and CLI login, and the daemon starts installing a missing CLI on its own. Use check_secret for secret values and request_auth for setup. The integration loads at the start of the next turn.",
    parameters: Type.Object({
      integrationId: Type.String({ pattern: SLUG_PATTERN }),
      config: Type.Optional(Type.Record(Type.String(), Type.String())),
    }),
    async execute(_toolCallId, params) {
      const response = await client.rpc.integrations.enable.$post({
        json: { integrationId: params.integrationId, config: params.config ?? {} },
      });

      if (!response.ok) {
        throw await failure(response, "enable_integration");
      }

      const result = await response.json();

      if (result.status !== "enabled" || result.setup.cli?.installing !== true) {
        return json(result);
      }

      const next = result.setup.cli.login
        ? `Call request_auth with kind cli-login and integration "${params.integrationId}" next; the card shows install progress and then sign-in.`
        : "It is ready once the install finishes.";

      return text(
        `${JSON.stringify(result, null, 2)}\n\nThe daemon started installing the ${result.name} CLI in the background. ${next}`,
      );
    },
  });

  const disableIntegration = defineTool({
    name: "disable_integration",
    label: "Disable integration",
    description:
      "Remove a skill or module from this profile: a built-in integration or one written or copied here. Its folder is deleted and a built-in's saved config is cleared. Pass the id from list_integrations; for a copy, either its id here or its source's id works. Only call this when the user asks to remove it. It stays loaded for the rest of this turn.",
    parameters: Type.Object({ integrationId: Type.String({ minLength: 1 }) }),
    async execute(_toolCallId, params) {
      const response = await client.rpc.integrations.disable.$post({
        json: { integrationId: params.integrationId },
      });

      if (!response.ok) {
        throw await failure(response, "disable_integration");
      }

      const { integration } = await response.json();

      return text(
        `Disabled the ${integration.name} ${integration.kind} and deleted ${integration.path}.`,
      );
    },
  });

  return [listIntegrations, copyIntegration, enableIntegration, disableIntegration];
}

function createWebTools(
  readTool: ReturnType<typeof createPdfAwareReadTool>,
  downloadsDir: string,
): ToolDefinition[] {
  const webFetch = defineTool({
    name: "web_fetch",
    label: "Fetch web page",
    description:
      'Fetch an http or https URL and return clean markdown for HTML pages or raw text for plain text, markdown, and JSON responses (capped at 32 KB). Prefer this over curl for reading docs and articles. Images come back as an image attachment. PDFs (up to 20 MB) are saved to a temporary path and return kind "pdf" with the page count, that path, and the first 32 KB of text with "--- Page N ---" markers; when nextOffset is set, continue with read on the path at that offset. Saved images and PDFs last until this turn ends. Returns kind "blocked" when the site refuses automated requests, redirects to a login page, or needs JavaScript to render. Do not retry a blocked URL; follow the hint.',
    parameters: Type.Object({
      url: Type.String({ minLength: 1 }),
      timeoutMs: Type.Optional(Type.Integer({ minimum: 1000, maximum: 60000 })),
    }),
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const result = await fetchWebPage({
        url: params.url,
        downloadsDir,
        ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
      });

      if (result.kind !== "image") {
        return json(result);
      }

      const image = await readTool.execute(
        toolCallId,
        { path: result.path },
        signal,
        onUpdate,
        ctx,
      );

      return {
        content: [
          { type: "text" as const, text: `Fetched ${result.url}, saved to ${result.path}.` },
          ...image.content,
        ],
        details: {},
      };
    },
  });

  return [webFetch];
}

function createReminderTools(client: InternalClient): ToolDefinition[] {
  const scheduleReminder = defineTool({
    name: "schedule_reminder",
    label: "Schedule reminder",
    description:
      "Schedule a one-shot reminder that wakes a new turn in this session at a future time (provide either fireAt as an ISO-8601 timestamp or delaySeconds). Registering an existing name replaces it. Use cron/ files for recurring schedules instead.",
    parameters: Type.Object({
      name: Type.String({ pattern: SLUG_PATTERN }),
      fireAt: Type.Optional(Type.String({ minLength: 1 })),
      delaySeconds: Type.Optional(Type.Integer({ minimum: 1 })),
      prompt: Type.String({ minLength: 1 }),
    }),
    async execute(_toolCallId, params) {
      let jsonBody:
        | { kind: "at"; name: string; fireAt: string; prompt: string }
        | { kind: "in"; name: string; delaySeconds: number; prompt: string };

      if (params.fireAt !== undefined && params.delaySeconds === undefined) {
        jsonBody = {
          kind: "at",
          name: params.name,
          fireAt: params.fireAt,
          prompt: params.prompt,
        };
      } else if (params.delaySeconds !== undefined && params.fireAt === undefined) {
        jsonBody = {
          kind: "in",
          name: params.name,
          delaySeconds: params.delaySeconds,
          prompt: params.prompt,
        };
      } else {
        throw new Error("Provide exactly one of fireAt or delaySeconds");
      }

      const response = await client.rpc.reminders.$post({ json: jsonBody });

      if (!response.ok) {
        throw await failure(response, "schedule_reminder");
      }

      return json(await response.json());
    },
  });
  const listReminders = defineTool({
    name: "list_reminders",
    label: "List reminders",
    description: "List this profile's pending one-shot reminders.",
    parameters: Type.Object({}),
    async execute() {
      const response = await client.rpc.reminders.$get();

      if (!response.ok) {
        throw await failure(response, "list_reminders");
      }

      return json((await response.json()).reminders);
    },
  });
  const cancelReminder = defineTool({
    name: "cancel_reminder",
    label: "Cancel reminder",
    description: "Cancel a pending one-shot reminder by name.",
    parameters: Type.Object({ name: Type.String({ pattern: SLUG_PATTERN }) }),
    async execute(_toolCallId, params) {
      const response = await client.rpc.reminders[":name"].$delete({
        param: { name: params.name },
      });

      if (!response.ok) {
        throw await failure(response, "cancel_reminder");
      }

      const { cancelled } = await response.json();

      return text(cancelled ? `Cancelled ${params.name}.` : `No reminder named ${params.name}.`);
    },
  });

  return [scheduleReminder, listReminders, cancelReminder];
}

const RENDER_UI_DESCRIPTION = `Render structured content inline in your chat response, built from the fixed component catalog below. Use it for tables, metrics, charts, tabs, and status cards that belong in the answer itself. This is the default for visual answers. When the user asks for a standalone page or app, write an artifact instead and follow the artifacts skill.

Spec shape: { "root": "<rootKey>", "elements": { "<key>": { "type": "<Component>", "props": { ... }, "children": ["<childKey>", ...] } }, "state"?: { ... } }.
Every element must include a "children" array (use [] for leaf components), and every child key must exist in "elements".

Available components (${TETHERBOX_UI_COMPONENT_NAMES.join(", ")}):
- Stack: { direction?: "vertical"|"horizontal", gap?: "sm"|"md"|"lg", align?: "start"|"center"|"end"|"stretch", wrap?: boolean } (children)
- Grid: { columns?: 1|2|3|4, gap?: "sm"|"md"|"lg" } (children)
- Heading: { text, level?: 1|2|3|4 }
- Text: { text, tone?: "default"|"muted"|"destructive", size?: "xs"|"sm"|"base" }
- Separator: { orientation?: "horizontal"|"vertical" }
- Metric: { label, value, description?, trend?: "up"|"down"|"neutral" }
- Card: { title?, description?, size?: "default"|"sm" } (children)
- Table: { caption?, columns: [{ key, label, align?: "left"|"center"|"right" }], rows: [Record<string, string|number|boolean|null>] }
- Chart: { kind: "bar"|"line"|"area"|"pie", title?, description?, xKey, series: [{ key, label, color? }], data: [Record<string, string|number>], height?: 140..600, showLegend?: boolean }
- Tabs: { defaultValue?, variant?: "default"|"line", items: [{ value, label }] } (children: TabPanel)
- TabPanel: { value } (children)
- Badge: { label, variant?: "default"|"secondary"|"success"|"destructive"|"outline" }
- Alert: { title, description?, variant?: "default"|"destructive" } (optional children)
- Accordion: { multiple?: boolean, items: [{ value, title, content }] }
- Progress: { label?, value, max?, showValue?: boolean }`;

async function resolveProfileFilePath(profileDir: string, rawPath: string): Promise<string> {
  const profileRoot = await realpath(profileDir);
  const normalized = normalizeProfileRelativePath(rawPath);

  if (normalized === undefined) {
    throw new Error("path must be a relative path inside the profile directory");
  }

  const target = resolve(profileRoot, normalized);
  const resolvedTarget = await realpath(target).catch(() => {
    throw new Error(`file not found: ${normalized}`);
  });

  if (resolvedTarget !== profileRoot && !resolvedTarget.startsWith(`${profileRoot}${sep}`)) {
    throw new Error("path must stay inside the profile directory");
  }

  const info = await stat(resolvedTarget);

  if (!info.isFile()) {
    throw new Error(`path is not a regular file: ${normalized}`);
  }

  return relative(profileRoot, resolvedTarget);
}

function createPresentationTools(profileDir: string): ToolDefinition[] {
  const titleParameter = Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 200,
      description: "Display title. Defaults to the file name.",
    }),
  );

  const presentArtifact = defineTool({
    name: PRESENT_ARTIFACT_TOOL_NAME,
    label: "Present artifact",
    description: `Open an artifact you wrote in the web app's side panel. Artifacts live in ${profileLayout.artifactsDir}/ and are a self-contained HTML page (.html) or React component (.jsx or .tsx). Read the artifacts skill before writing one.`,
    exposure: "model-only",
    parameters: Type.Object({
      path: Type.String({
        minLength: 1,
        maxLength: 1000,
        description: `Path relative to the profile directory, inside ${profileLayout.artifactsDir}/.`,
      }),
      title: titleParameter,
    }),
    async execute(_toolCallId, params) {
      const parsed = displayFileArgsSchema.safeParse(params);

      if (!parsed.success) {
        throw new Error(`present_artifact: ${parsed.error.message}`);
      }

      const relPath = await resolveProfileFilePath(profileDir, parsed.data.path);

      if (!relPath.startsWith(`${profileLayout.artifactsDir}${sep}`)) {
        throw new Error(
          `Artifacts must live in ${profileLayout.artifactsDir}/. To display any other file, use ${SHOW_FILE_TOOL_NAME}.`,
        );
      }

      const kind = inferArtifactKindFromPath(relPath);

      if (kind === undefined) {
        throw new Error(
          `Unsupported artifact type for ${relPath}. Supported extensions: ${ARTIFACT_FILE_EXTENSIONS.join(", ")}.`,
        );
      }

      return json({ path: relPath, kind, title: parsed.data.title ?? basename(relPath) });
    },
  });

  const showFile = defineTool({
    name: SHOW_FILE_TOOL_NAME,
    label: "Show file",
    description: `Display an existing file from this profile directory to the user. Images render inline in your reply. Markdown and PDF open in the side panel. Supported extensions: ${SHOWABLE_FILE_EXTENSIONS.join(", ")}.`,
    exposure: "model-only",
    parameters: Type.Object({
      path: Type.String({
        minLength: 1,
        maxLength: 1000,
        description: "Path to the file relative to the profile directory.",
      }),
      title: titleParameter,
    }),
    async execute(_toolCallId, params) {
      const parsed = displayFileArgsSchema.safeParse(params);

      if (!parsed.success) {
        throw new Error(`show_file: ${parsed.error.message}`);
      }

      const relPath = await resolveProfileFilePath(profileDir, parsed.data.path);
      const kind = inferFileKindFromPath(relPath);

      if (kind === undefined) {
        throw new Error(
          inferArtifactKindFromPath(relPath) === undefined
            ? `Unsupported file type for ${relPath}. Supported extensions: ${SHOWABLE_FILE_EXTENSIONS.join(", ")}.`
            : `${relPath} is an artifact type. Present artifacts from ${profileLayout.artifactsDir}/ with ${PRESENT_ARTIFACT_TOOL_NAME}.`,
        );
      }

      return json({ path: relPath, kind, title: parsed.data.title ?? basename(relPath) });
    },
  });

  const renderUi = defineTool({
    name: RENDER_UI_TOOL_NAME,
    label: "Render UI",
    description: RENDER_UI_DESCRIPTION,
    exposure: "model-only",
    parameters: Type.Object({
      title: Type.Optional(
        Type.String({
          minLength: 1,
          maxLength: 200,
          description: "Optional title shown above the rendered UI.",
        }),
      ),
      spec: Type.Object(
        {
          root: Type.String({ minLength: 1 }),
          elements: Type.Record(
            Type.String(),
            Type.Object({
              type: Type.String({ minLength: 1 }),
              props: Type.Record(Type.String(), Type.Unknown()),
              children: Type.Array(Type.String()),
              slots: Type.Optional(Type.Record(Type.String(), Type.Array(Type.String()))),
              visible: Type.Optional(Type.Unknown()),
              repeat: Type.Optional(Type.Unknown()),
            }),
          ),
          state: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
        },
        { description: "Validated json-render spec tree." },
      ),
    }),
    async execute(_toolCallId, params) {
      const parsed = parseRenderUiArgs(params);

      if (!parsed.ok) {
        throw new Error(`render_ui: ${parsed.error}`);
      }

      return text(`Rendered ${parsed.data.title ?? "UI"}.`);
    },
  });

  return [presentArtifact, showFile, renderUi];
}

export function createBuiltinTools(
  client: InternalClient,
  fetchWithSecret: ModuleContext["fetchWithSecret"],
  profileDir: string,
  downloadsDir: string,
): ToolDefinition[] {
  const readTool = createPdfAwareReadTool(profileDir);

  return [
    ...createWebTools(readTool, downloadsDir),
    readTool,
    ...createProfileTools(client, fetchWithSecret),
    ...createAuthTools(),
    ...createPresentationTools(profileDir),
    ...createQuestionnaireTools(),
    ...createPollTools(client),
    ...createIntegrationTools(client),
    ...createReminderTools(client),
  ];
}
