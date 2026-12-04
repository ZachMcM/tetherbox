import { realpath, stat } from "node:fs/promises";
import { basename, relative, resolve, sep } from "node:path";
import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  ARTIFACT_FILE_EXTENSIONS,
  ASK_QUESTIONS_TOOL_NAME,
  askQuestionsArgsSchema,
  buddyColorSchema,
  buddyGazeSchema,
  buddyShapeSchema,
  createAgentProfileArgsSchema,
  createAgentSessionArgsSchema,
  displayFileArgsSchema,
  inferArtifactKindFromPath,
  inferFileKindFromPath,
  installStarterArgsSchema,
  integrationKey,
  listAgentSessionsArgsSchema,
  listIntegrationsArgsSchema,
  MAX_SESSION_DIGEST_MESSAGES,
  normalizeProfileRelativePath,
  parseRenderUiArgs,
  PRESENT_ARTIFACT_TOOL_NAME,
  PROFILE_DESCRIPTION_MAX_LENGTH,
  profileLayout,
  REMOVE_INTEGRATION_TOOL_NAME,
  removeIntegrationArgsSchema,
  RENDER_UI_TOOL_NAME,
  REQUEST_SETUP_TOOL_NAME,
  requestSetupArgsSchema,
  sendAgentMessageArgsSchema,
  setIntegrationEnabledArgsSchema,
  SHOW_FILE_TOOL_NAME,
  SHOWABLE_FILE_EXTENSIONS,
  TETHERBOX_UI_COMPONENT_NAMES,
  updateAgentProfileArgsSchema,
  type InternalClient,
  type IntegrationRef,
  type ModuleContext,
  undeclaredSecretMessage,
} from "@tetherbox/core";
import { Type } from "typebox";
import { createPdfAwareReadTool } from "./read-tool.ts";
import { fetchWebPage } from "./web-fetch.ts";

const SLUG_PATTERN = "^[a-z0-9][a-z0-9-]{0,62}$";
const SECRET_KEY_PATTERN = "^[A-Z][A-Z0-9_]{0,127}$";
const MAX_PROXY_BODY_CHARS = 32 * 1024;
const strictToolObject = { additionalProperties: false };

const integrationRefParameter = Type.Union([
  Type.Object(
    {
      kind: Type.Union([Type.Literal("skill"), Type.Literal("module")]),
      id: Type.String({ pattern: SLUG_PATTERN }),
    },
    strictToolObject,
  ),
  Type.Object(
    {
      kind: Type.Literal("mcp"),
      name: Type.String({ pattern: SLUG_PATTERN }),
    },
    strictToolObject,
  ),
]);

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
      "Report whether a secret key (such as LINEAR_API_KEY) that an enabled integration or a webhook declares is stored, and its binding kind, without revealing its value. Never ask for a secret value in chat.",
    parameters: Type.Object({ key: Type.String({ pattern: SECRET_KEY_PATTERN }) }),
    async execute(_toolCallId, params) {
      const response = await client.rpc.secrets[":key"].$get({ param: { key: params.key } });

      if (!response.ok) {
        throw await failure(response, "check_secret");
      }

      const result = await response.json();

      switch (result.status) {
        case "undeclared":
          return text(undeclaredSecretMessage(params.key));
        case "missing":
          return text(`${params.key} is not set.`);
        case "set":
          return text(`${params.key} is set (${result.kind}).`);
        default: {
          const exhaustive: never = result;

          return exhaustive;
        }
      }
    },
  });
  const proxyFetch = defineTool({
    name: "fetch_with_secret",
    label: "Fetch with secret",
    description:
      "Send an HTTPS request through the daemon's domain-pinned secret proxy, injecting the named proxy-bound secret or OAuth token without exposing its value. The key must be declared by an integration enabled in this profile. Use this to probe APIs while reverse-engineering or testing an integration.",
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
      "Check skill and module manifests, MCP server files, integration config, and cron and webhook definitions against the daemon's schemas. Run this after editing those files. Changes take effect when this turn ends.",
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

function integrationChangeText(
  action: string,
  {
    ref,
    needsSetup,
  }: {
    ref: IntegrationRef;
    needsSetup: boolean;
  },
) {
  return text(
    `${action} ${integrationKey(ref)}. This change takes effect on the next turn.${
      needsSetup
        ? ` This integration needs setup. If connecting it, call request_setup next with ref ${JSON.stringify(ref)} and a short reason.`
        : " No setup is needed."
    }`,
  );
}

function createIntegrationTools(client: InternalClient): ToolDefinition[] {
  const list = defineTool({
    name: "list_integrations",
    label: "List integrations",
    description:
      "List installed integrations, their status in this profile, and shipped starters with their required config keys. Integrations added by editing files appear on the next turn.",
    parameters: Type.Object({}, strictToolObject),
    async execute(_id, params) {
      listIntegrationsArgsSchema.parse(params);
      const response = await client.rpc.integrations.$get();

      if (!response.ok) {
        throw await failure(response, "list_integrations");
      }

      return text(JSON.stringify(await response.json()));
    },
  });
  const install = defineTool({
    name: "install_starter",
    label: "Install starter",
    description:
      "Install a shipped starter and enable it in this profile. Supply only non-secret config values.",
    parameters: Type.Object(
      {
        starterId: Type.String({ pattern: SLUG_PATTERN }),
        config: Type.Optional(Type.Record(Type.String(), Type.String())),
      },
      strictToolObject,
    ),
    async execute(_id, params) {
      const input = installStarterArgsSchema.parse(params);
      const response = await client.rpc.integrations.install.$post({ json: input });

      if (!response.ok) {
        throw await failure(response, "install_starter");
      }

      return integrationChangeText("Installed", await response.json());
    },
  });
  const setEnabled = defineTool({
    name: "set_integration_enabled",
    label: "Set integration enabled",
    description:
      "Enable or disable an installed integration in this profile, or in another profile when profileId is set.",
    parameters: Type.Object(
      {
        ref: integrationRefParameter,
        enabled: Type.Boolean(),
        profileId: Type.Optional(Type.String({ pattern: SLUG_PATTERN })),
      },
      strictToolObject,
    ),
    async execute(_id, params) {
      const input = setIntegrationEnabledArgsSchema.parse(params);
      const response = await client.rpc.integrations.enabled.$put({ json: input });

      if (!response.ok) {
        throw await failure(response, "set_integration_enabled");
      }

      return integrationChangeText(input.enabled ? "Enabled" : "Disabled", await response.json());
    },
  });

  const requestSetup = defineTool({
    name: REQUEST_SETUP_TOOL_NAME,
    label: "Request setup",
    description:
      "Show an inline card where the user can set up an integration. Give a one-sentence reason. This hands off to the user and ends the turn.",
    exposure: "model-only",
    parameters: Type.Object(
      {
        ref: integrationRefParameter,
        reason: Type.String({ minLength: 1, maxLength: 500 }),
      },
      strictToolObject,
    ),
    async execute(_id, params) {
      const input = requestSetupArgsSchema.parse(params);
      const response = await client.rpc.integrations.setup.$post({ json: { ref: input.ref } });

      if (!response.ok) {
        throw await failure(response, REQUEST_SETUP_TOOL_NAME);
      }

      return text("Showed the user a setup card. Waiting for them to finish setup.");
    },
  });
  const remove = defineTool({
    name: REMOVE_INTEGRATION_TOOL_NAME,
    label: "Remove integration",
    description:
      "Ask the user to confirm removing an integration from every profile. This hands off to the user and ends the turn.",
    exposure: "model-only",
    parameters: Type.Object(
      {
        ref: integrationRefParameter,
        reason: Type.String({ minLength: 1, maxLength: 500 }),
      },
      strictToolObject,
    ),
    async execute(_id, params) {
      removeIntegrationArgsSchema.parse(params);

      return text("Showed the user a removal confirmation. Waiting for their decision.");
    },
  });

  return [list, install, setEnabled, requestSetup, remove];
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
      Type.Object(
        {
          value: Type.String({ minLength: 1, maxLength: 120 }),
          label: Type.String({ minLength: 1, maxLength: 200 }),
          description: Type.Optional(Type.String({ minLength: 1, maxLength: 400 })),
        },
        strictToolObject,
      ),
      { minItems: 1, maxItems: 20 },
    ),
    otherPlaceholder: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  };

  const askQuestions = defineTool({
    name: ASK_QUESTIONS_TOOL_NAME,
    label: "Ask questions",
    description:
      "Ask the user one or more structured questions (single choice, multiple choice, or freeform text). This hands off to the user and ends the turn so they can answer in the next turn.",
    exposure: "model-only",
    parameters: Type.Object(
      {
        title: Type.Optional(
          Type.String({
            minLength: 1,
            maxLength: 200,
            description: "Optional heading shown above the questions.",
          }),
        ),
        questions: Type.Array(
          Type.Union([
            Type.Object({ kind: Type.Literal("single"), ...choiceFields }, strictToolObject),
            Type.Object({ kind: Type.Literal("multiple"), ...choiceFields }, strictToolObject),
            Type.Object(
              {
                kind: Type.Literal("text"),
                ...questionFields,
                placeholder: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
              },
              strictToolObject,
            ),
          ]),
          { minItems: 1, maxItems: 12 },
        ),
      },
      strictToolObject,
    ),
    async execute(_toolCallId, params) {
      const parsed = askQuestionsArgsSchema.safeParse(params);

      if (!parsed.success) {
        throw new Error(`${ASK_QUESTIONS_TOOL_NAME}: ${parsed.error.message}`);
      }

      const count = parsed.data.questions.length;

      return text(
        `Asked the user ${count} ${count === 1 ? "question" : "questions"}. Waiting for their reply.`,
      );
    },
  });

  return [askQuestions];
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

function literalUnion<const T extends string>(values: readonly T[]) {
  return Type.Union(values.map((value) => Type.Literal(value)));
}

const profileIdParameter = Type.String({ pattern: SLUG_PATTERN });
const sessionIdParameter = Type.String({ format: "uuid" });
const profileFieldParameters = {
  name: Type.String({ minLength: 1 }),
  description: Type.Optional(Type.String({ maxLength: PROFILE_DESCRIPTION_MAX_LENGTH })),
  buddy: Type.Optional(
    Type.Object(
      {
        shape: literalUnion(buddyShapeSchema.options),
        color: literalUnion(buddyColorSchema.options),
        gaze: literalUnion(buddyGazeSchema.options),
      },
      strictToolObject,
    ),
  ),
};

function createOrchestrationTools(client: InternalClient): ToolDefinition[] {
  const listProfiles = defineTool({
    name: "list_profiles",
    label: "List profiles",
    description:
      "List every profile on this VM with its name, description, buddy, and enabled integrations.",
    parameters: Type.Object({}, strictToolObject),
    async execute() {
      const response = await client.rpc.profiles.$get();

      if (!response.ok) {
        throw await failure(response, "list_profiles");
      }

      return json((await response.json()).profiles);
    },
  });
  const createProfile = defineTool({
    name: "create_profile",
    label: "Create profile",
    description:
      "Create a profile. The description is the profile's standing instructions and is included in every turn it runs. Enable integrations on it with set_integration_enabled and profileId.",
    parameters: Type.Object(
      { id: profileIdParameter, ...profileFieldParameters },
      strictToolObject,
    ),
    async execute(_id, params) {
      const input = createAgentProfileArgsSchema.parse(params);
      const response = await client.rpc.profiles.$post({ json: input });

      if (!response.ok) {
        throw await failure(response, "create_profile");
      }

      return json((await response.json()).profile);
    },
  });
  const updateProfile = defineTool({
    name: "update_profile",
    label: "Update profile",
    description: "Change a profile's name, description, or buddy. Omitted fields stay the same.",
    parameters: Type.Object(
      {
        profileId: profileIdParameter,
        name: Type.Optional(profileFieldParameters.name),
        description: profileFieldParameters.description,
        buddy: profileFieldParameters.buddy,
      },
      strictToolObject,
    ),
    async execute(_id, { profileId, ...fields }) {
      const input = updateAgentProfileArgsSchema.parse(fields);
      const response = await client.rpc.profiles[":profileId"].$patch({
        param: { profileId },
        json: input,
      });

      if (!response.ok) {
        throw await failure(response, "update_profile");
      }

      return json((await response.json()).profile);
    },
  });
  const listSessions = defineTool({
    name: "list_sessions",
    label: "List sessions",
    description:
      "List the 50 most recently updated unarchived sessions with their status, in one profile or across all profiles.",
    parameters: Type.Object({ profileId: Type.Optional(profileIdParameter) }, strictToolObject),
    async execute(_id, params) {
      const { profileId } = listAgentSessionsArgsSchema.parse(params);
      const response = await client.rpc.sessions.$get({
        query: profileId === undefined ? {} : { profileId },
      });

      if (!response.ok) {
        throw await failure(response, "list_sessions");
      }

      return json((await response.json()).sessions);
    },
  });
  const readSession = defineTool({
    name: "read_session",
    label: "Read session",
    description:
      "Read a session's status and its latest user and assistant messages. A running status means a turn is still in progress.",
    parameters: Type.Object(
      {
        sessionId: sessionIdParameter,
        messages: Type.Optional(
          Type.Integer({
            minimum: 1,
            maximum: MAX_SESSION_DIGEST_MESSAGES,
            description: "How many of the latest messages to return. Defaults to 3.",
          }),
        ),
      },
      strictToolObject,
    ),
    async execute(_id, { sessionId, messages }) {
      const response = await client.rpc.sessions[":sessionId"].$get({
        param: { sessionId },
        query: messages === undefined ? {} : { messages: String(messages) },
      });

      if (!response.ok) {
        throw await failure(response, "read_session");
      }

      return json(await response.json());
    },
  });
  const createSession = defineTool({
    name: "create_session",
    label: "Create session",
    description:
      "Start a new session in a profile with a first message. The turn runs in the background, so this returns right away. Check on it later with read_session.",
    parameters: Type.Object(
      {
        profileId: profileIdParameter,
        prompt: Type.String({ minLength: 1 }),
        title: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
      },
      strictToolObject,
    ),
    async execute(_id, { profileId, ...fields }) {
      const input = createAgentSessionArgsSchema.parse(fields);
      const response = await client.rpc.profiles[":profileId"].sessions.$post({
        param: { profileId },
        json: input,
      });

      if (!response.ok) {
        throw await failure(response, "create_session");
      }

      return json((await response.json()).session);
    },
  });
  const sendToSession = defineTool({
    name: "send_to_session",
    label: "Send to session",
    description:
      "Send a message to another session. It queues behind any running turn and returns right away. Check on the reply later with read_session.",
    parameters: Type.Object(
      { sessionId: sessionIdParameter, text: Type.String({ minLength: 1 }) },
      strictToolObject,
    ),
    async execute(_id, { sessionId, ...fields }) {
      const input = sendAgentMessageArgsSchema.parse(fields);
      const response = await client.rpc.sessions[":sessionId"].messages.$post({
        param: { sessionId },
        json: input,
      });

      if (!response.ok) {
        throw await failure(response, "send_to_session");
      }

      return text(`Sent to session ${sessionId}.`);
    },
  });

  return [
    listProfiles,
    createProfile,
    updateProfile,
    listSessions,
    readSession,
    createSession,
    sendToSession,
  ];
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
    ...createIntegrationTools(client),
    ...createPresentationTools(profileDir),
    ...createQuestionnaireTools(),
    ...createPollTools(client),
    ...createReminderTools(client),
    ...createOrchestrationTools(client),
  ];
}
