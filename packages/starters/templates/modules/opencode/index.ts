import type { ModuleContext, ModuleToolResult, TetherboxModule } from "@tetherbox/core";

const MAX_RESULT_CHARS = 32 * 1024;
const MAX_ERROR_CHARS = 2000;
const REQUEST_TIMEOUT_MS = 30_000;
const DIRECTORY_PROPERTY = {
  type: "string",
  description: "Optional project directory path on the remote OpenCode host.",
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asObject(params: unknown): Record<string, unknown> {
  return isRecord(params) ? params : {};
}

function requireString(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];

  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Expected non-empty string for "${key}"`);
  }

  return value.trim();
}

function optionalString(obj: Record<string, unknown>, key: string): string | undefined {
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

function optionalNumber(obj: Record<string, unknown>, key: string): number | undefined {
  const value = obj[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Expected finite number for "${key}"`);
  }

  return value;
}

function optionalBoolean(obj: Record<string, unknown>, key: string): boolean | undefined {
  const value = obj[key];

  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "boolean") {
    throw new Error(`Expected boolean for "${key}"`);
  }

  return value;
}

function cappedJsonResult(value: unknown): ModuleToolResult {
  const safeValue = value === undefined ? null : value;
  const serialized = JSON.stringify(safeValue, null, 2);

  if (serialized.length <= MAX_RESULT_CHARS) {
    return { kind: "json", value: safeValue };
  }

  return {
    kind: "json",
    value: {
      truncated: true,
      body: serialized.slice(0, MAX_RESULT_CHARS),
    },
  };
}

function buildQuery(entries: ReadonlyArray<readonly [string, string | undefined]>): string {
  const query = new URLSearchParams();

  for (const [key, value] of entries) {
    if (value !== undefined) {
      query.set(key, value);
    }
  }

  const serialized = query.toString();

  return serialized === "" ? "" : `?${serialized}`;
}

function resolveServerBaseUrl(rawServerUrl: string | undefined): string | undefined {
  const trimmed = rawServerUrl?.trim();

  if (trimmed === undefined || trimmed === "") {
    return undefined;
  }

  const parsed = URL.parse(trimmed);

  if (
    parsed === null ||
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    return undefined;
  }

  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

async function openCodeRequest(
  ctx: ModuleContext,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<ModuleToolResult> {
  const baseUrl = resolveServerBaseUrl(ctx.config.serverUrl);

  if (baseUrl === undefined) {
    return {
      kind: "text",
      text: "Missing or invalid opencode.serverUrl config (expected an http or https URL without query or fragment). Call request_setup for module/opencode.",
    };
  }

  const headers: Record<string, string> = { Accept: "application/json" };
  const requestInit: RequestInit = {
    method: init?.method ?? "GET",
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };

  if (init?.body !== undefined) {
    headers["Content-Type"] = "application/json";
    requestInit.body = JSON.stringify(init.body);
  }

  const response = await fetch(`${baseUrl}${path}`, requestInit);
  const raw = await response.text();

  if (!response.ok) {
    throw new Error(
      `OpenCode server returned ${response.status}: ${raw.slice(0, MAX_ERROR_CHARS)}`,
    );
  }

  if (raw.trim() === "") {
    return { kind: "json", value: { ok: true, status: response.status } };
  }

  try {
    return cappedJsonResult(JSON.parse(raw));
  } catch {
    return {
      kind: "text",
      text: raw.length > MAX_RESULT_CHARS ? `${raw.slice(0, MAX_RESULT_CHARS)}\n[truncated]` : raw,
    };
  }
}

export default {
  name: "opencode",
  description:
    "Dispatch and monitor coding sessions on a remote `opencode serve` instance over HTTP.",
  requiredSecrets: [],
  tools: [
    {
      name: "list_sessions",
      description: "List coding sessions on the remote OpenCode server.",
      parameters: {
        type: "object",
        properties: {
          directory: DIRECTORY_PROPERTY,
          roots: {
            type: "boolean",
            description: "Only return root sessions (exclude child sessions).",
          },
          search: {
            type: "string",
            description: "Optional case-insensitive title filter.",
          },
          limit: {
            type: "number",
            description: "Maximum number of sessions to return.",
          },
        },
        additionalProperties: false,
      },
      async execute(params, ctx) {
        const obj = asObject(params);
        const directory = optionalString(obj, "directory");
        const roots = optionalBoolean(obj, "roots");
        const search = optionalString(obj, "search");
        const limit = optionalNumber(obj, "limit");
        const qs = buildQuery([
          ["directory", directory],
          ["roots", roots === undefined ? undefined : String(roots)],
          ["search", search],
          ["limit", limit === undefined ? undefined : String(Math.max(1, Math.trunc(limit)))],
        ]);

        return openCodeRequest(ctx, `/session${qs}`);
      },
    },
    {
      name: "get_session",
      description: "Get metadata for a specific OpenCode session.",
      parameters: {
        type: "object",
        properties: {
          sessionId: { type: "string", description: "OpenCode session ID." },
          directory: DIRECTORY_PROPERTY,
        },
        required: ["sessionId"],
        additionalProperties: false,
      },
      async execute(params, ctx) {
        const obj = asObject(params);
        const sessionId = requireString(obj, "sessionId");
        const qs = buildQuery([["directory", optionalString(obj, "directory")]]);

        return openCodeRequest(ctx, `/session/${encodeURIComponent(sessionId)}${qs}`);
      },
    },
    {
      name: "create_session",
      description: "Create a new coding session on the remote OpenCode server.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Optional session title." },
          parentId: { type: "string", description: "Optional parent session ID." },
          directory: DIRECTORY_PROPERTY,
        },
        additionalProperties: false,
      },
      async execute(params, ctx) {
        const obj = asObject(params);
        const payload: Record<string, unknown> = {};
        const title = optionalString(obj, "title");
        const parentId = optionalString(obj, "parentId");

        if (title !== undefined) {
          payload.title = title;
        }

        if (parentId !== undefined) {
          payload.parentID = parentId;
        }

        const qs = buildQuery([["directory", optionalString(obj, "directory")]]);

        return openCodeRequest(ctx, `/session${qs}`, { method: "POST", body: payload });
      },
    },
    {
      name: "get_status",
      description:
        "Get current status for active OpenCode sessions. Sessions absent from the returned map are idle.",
      parameters: {
        type: "object",
        properties: {
          directory: DIRECTORY_PROPERTY,
        },
        additionalProperties: false,
      },
      async execute(params, ctx) {
        const obj = asObject(params);
        const qs = buildQuery([["directory", optionalString(obj, "directory")]]);

        return openCodeRequest(ctx, `/session/status${qs}`);
      },
    },
    {
      name: "get_messages",
      description: "Fetch messages and parts for an OpenCode session.",
      parameters: {
        type: "object",
        properties: {
          sessionId: { type: "string", description: "OpenCode session ID." },
          limit: { type: "number", description: "Maximum number of messages to return." },
          before: {
            type: "string",
            description: "Optional pagination cursor to fetch messages before this ID.",
          },
          directory: DIRECTORY_PROPERTY,
        },
        required: ["sessionId"],
        additionalProperties: false,
      },
      async execute(params, ctx) {
        const obj = asObject(params);
        const sessionId = requireString(obj, "sessionId");
        const limit = optionalNumber(obj, "limit");
        const before = optionalString(obj, "before");
        const qs = buildQuery([
          ["directory", optionalString(obj, "directory")],
          ["limit", limit === undefined ? undefined : String(Math.max(1, Math.trunc(limit)))],
          ["before", before],
        ]);

        return openCodeRequest(ctx, `/session/${encodeURIComponent(sessionId)}/message${qs}`);
      },
    },
    {
      name: "send_prompt",
      description:
        "Queue a prompt asynchronously on an OpenCode session without blocking. Call register_poll_job right after dispatching so a new turn wakes when the session becomes idle.",
      parameters: {
        type: "object",
        properties: {
          sessionId: { type: "string", description: "OpenCode session ID." },
          prompt: { type: "string", description: "Prompt or follow-up text to send." },
          agent: { type: "string", description: "Optional OpenCode agent name." },
          providerId: {
            type: "string",
            description: "Optional provider ID (must be passed together with modelId).",
          },
          modelId: {
            type: "string",
            description: "Optional model ID (must be passed together with providerId).",
          },
          noReply: {
            type: "boolean",
            description: "When true, append context to the session without triggering a reply.",
          },
          directory: DIRECTORY_PROPERTY,
        },
        required: ["sessionId", "prompt"],
        additionalProperties: false,
      },
      async execute(params, ctx) {
        const obj = asObject(params);
        const sessionId = requireString(obj, "sessionId");
        const prompt = requireString(obj, "prompt");
        const agent = optionalString(obj, "agent");
        const providerId = optionalString(obj, "providerId");
        const modelId = optionalString(obj, "modelId");
        const noReply = optionalBoolean(obj, "noReply");

        if ((providerId === undefined) !== (modelId === undefined)) {
          throw new Error('Pass both "providerId" and "modelId" together, or omit both.');
        }

        const payload: Record<string, unknown> = {
          parts: [{ type: "text", text: prompt }],
        };

        if (agent !== undefined) {
          payload.agent = agent;
        }

        if (providerId !== undefined && modelId !== undefined) {
          payload.model = { providerID: providerId, modelID: modelId };
        }

        if (noReply !== undefined) {
          payload.noReply = noReply;
        }

        const qs = buildQuery([["directory", optionalString(obj, "directory")]]);

        return openCodeRequest(ctx, `/session/${encodeURIComponent(sessionId)}/prompt_async${qs}`, {
          method: "POST",
          body: payload,
        });
      },
    },
    {
      name: "abort_session",
      description: "Abort an active run in an OpenCode session.",
      parameters: {
        type: "object",
        properties: {
          sessionId: { type: "string", description: "OpenCode session ID." },
          directory: DIRECTORY_PROPERTY,
        },
        required: ["sessionId"],
        additionalProperties: false,
      },
      async execute(params, ctx) {
        const obj = asObject(params);
        const sessionId = requireString(obj, "sessionId");
        const qs = buildQuery([["directory", optionalString(obj, "directory")]]);

        return openCodeRequest(ctx, `/session/${encodeURIComponent(sessionId)}/abort${qs}`, {
          method: "POST",
        });
      },
    },
  ],
} satisfies TetherboxModule;
