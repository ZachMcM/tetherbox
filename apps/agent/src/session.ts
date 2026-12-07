import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type AgentSessionEvent,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  ASK_QUESTIONS_TOOL_NAME,
  createInternalClient,
  createSecretProxyFetch,
  isPromptImageMimeType,
  integrationPath,
  REMOVE_INTEGRATION_TOOL_NAME,
  RENDER_UI_TOOL_NAME,
  REQUEST_SETUP_TOOL_NAME,
  resolveWebSearchMode,
  RUN_TOKEN_HEADER,
  sanitizeErrorText,
  type TurnInput,
  type TurnStreamEvent,
} from "@tetherbox/core";
import { startLlmForwarder } from "./llm-forwarder.ts";
import { createMcpExtensions } from "./mcp.ts";
import { loadModules } from "./modules.ts";
import {
  createSystemPromptExtension,
  formatTrigger,
  loadSystemPromptAppendix,
  readIntegrationConfig,
} from "./prompt.ts";
import { createBuiltinTools } from "./tools.ts";
import { createWebSearchTool } from "./web-search.ts";

const builtinSkillsDir = fileURLToPath(new URL("../skills", import.meta.url));
const CODEMODE_ON_ENTRY_TYPE = "tetherbox-codemode-on";
const CODEMODE_REMOVED_ENTRY_TYPE = "tetherbox-codemode-removed";
const PLACEHOLDER_OAUTH_LIFETIME_MS = 365 * 24 * 60 * 60 * 1000;
const USER_HANDOFF_TOOL_NAMES = new Set<string>([
  ASK_QUESTIONS_TOOL_NAME,
  REQUEST_SETUP_TOOL_NAME,
  REMOVE_INTEGRATION_TOOL_NAME,
]);

const WEB_ONLY_TOOL_NAMES = new Set<string>([ASK_QUESTIONS_TOOL_NAME, RENDER_UI_TOOL_NAME]);

function mapSessionEvent(event: AgentSessionEvent): TurnStreamEvent | undefined {
  if ("parentToolCallId" in event && event.parentToolCallId !== undefined) {
    return undefined;
  }

  switch (event.type) {
    case "message_update": {
      const { assistantMessageEvent } = event;

      switch (assistantMessageEvent.type) {
        case "text_delta":
          return { kind: "text_delta", delta: assistantMessageEvent.delta };
        case "thinking_delta":
          return { kind: "thinking_delta", delta: assistantMessageEvent.delta };
        default:
          return undefined;
      }
    }
    case "tool_execution_start":
      return {
        kind: "tool_start",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        args: event.args,
      };
    case "tool_execution_update":
      return {
        kind: "tool_update",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        partialResult: event.partialResult,
      };
    case "tool_execution_end":
      return {
        kind: "tool_end",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        result: event.result,
        isError: event.isError,
        ...(event.durationMs !== undefined ? { durationMs: event.durationMs } : {}),
      };
    case "message_end": {
      const message = event.message;

      if (
        typeof message === "object" &&
        message !== null &&
        "errorMessage" in message &&
        typeof message.errorMessage === "string"
      ) {
        return {
          kind: "message_end",
          message: { ...message, errorMessage: sanitizeErrorText(message.errorMessage) },
        };
      }

      return { kind: "message_end", message };
    }
    default:
      return undefined;
  }
}

/**
 * A placeholder OAuth credential never expires, so Pi formats requests for the subscription API
 * and never tries to refresh. The daemon swaps in the real token.
 */
async function seedModelAuth(input: TurnInput, authPath: string): Promise<void> {
  if (input.modelAuth.kind !== "placeholder-oauth") {
    return;
  }

  const credential = {
    type: "oauth",
    access: input.modelAuth.access,
    refresh: "tetherbox",
    expires: Date.now() + PLACEHOLDER_OAUTH_LIFETIME_MS,
  };

  await writeFile(authPath, JSON.stringify({ [input.model.provider]: credential }), {
    mode: 0o600,
  });
}

async function loadPromptImages(
  trigger: TurnInput["trigger"],
): Promise<{ type: "image"; data: string; mimeType: string }[]> {
  if (trigger.kind !== "user" && trigger.kind !== "channel") {
    return [];
  }

  const images = trigger.attachments.filter((attachment) =>
    isPromptImageMimeType(attachment.mimeType),
  );

  return Promise.all(
    images.map(async (attachment) => ({
      type: "image" as const,
      data: (await readFile(attachment.path)).toString("base64"),
      mimeType: attachment.mimeType,
    })),
  );
}

/**
 * Branches that ran while Code Mode was enabled deactivated custom tools that had `codemode`
 * exposure, so Pi's transcript restoration keeps them inactive unless we re-activate them once.
 */
export function restoreToolsFromCodemode(
  session: AgentSession,
  customTools: readonly ToolDefinition[],
): void {
  const { sessionManager } = session;
  const branch = sessionManager.getBranch();
  const hadCodemodeOn = branch.some(
    (entry) => entry.type === "custom" && entry.customType === CODEMODE_ON_ENTRY_TYPE,
  );
  const alreadyRestored = branch.some(
    (entry) => entry.type === "custom" && entry.customType === CODEMODE_REMOVED_ENTRY_TYPE,
  );

  if (!hadCodemodeOn || alreadyRestored) {
    return;
  }

  const active = session.getActiveToolNames().filter((name) => name !== "codemode");

  session.setActiveToolsByName([...new Set([...active, ...customTools.map((tool) => tool.name)])]);
  sessionManager.appendCustomEntry(CODEMODE_REMOVED_ENTRY_TYPE);
}

export async function runTurn(
  input: TurnInput,
  emit: (event: TurnStreamEvent) => void,
): Promise<void> {
  const { botDir, socketPath, runToken } = input;
  const client = createInternalClient({ socketPath, runToken });
  const forwarder = await startLlmForwarder(socketPath);
  const agentDir = await mkdtemp(join(tmpdir(), "tetherbox-run-"));

  try {
    const authPath = join(agentDir, "auth.json");

    await seedModelAuth(input, authPath);

    const modelRuntime = await ModelRuntime.create({
      authPath,
      modelsPath: join(agentDir, "models.json"),
    });
    const catalogModel = modelRuntime.getModel(input.model.provider, input.model.id);

    if (catalogModel === undefined) {
      throw new Error(`unknown model ${input.model.provider}/${input.model.id}`);
    }

    const webSearchMode = resolveWebSearchMode(input.model.provider, catalogModel.api);

    if (webSearchMode === undefined) {
      throw new Error(
        `model ${input.model.provider}/${input.model.id} (${catalogModel.api}) does not support built-in web search`,
      );
    }

    // TODO: Confirm every provider Pi supports honors a baseUrl override, and register custom
    // providers for BYO subscriptions that are not in Pi's catalog.
    const model = {
      ...catalogModel,
      baseUrl: forwarder.baseUrl(input.model.provider, catalogModel.baseUrl),
      headers: { ...catalogModel.headers, [RUN_TOKEN_HEADER]: runToken },
    };

    if (input.modelAuth.kind === "run-token-key") {
      await modelRuntime.setRuntimeApiKey(input.model.provider, runToken);
    }

    // The daemon's LLM proxy relays HTTP only, so Pi must not open WebSocket streams.
    const settingsManager = SettingsManager.inMemory({
      transport: "sse",
    });

    const fetchWithSecret = createSecretProxyFetch({ socketPath, runToken });
    const integrationConfig = await readIntegrationConfig(input.integrationsDir);
    const { tools: moduleTools, issues: moduleIssues } = await loadModules(
      input,
      {
        botId: input.botId,
        fetchWithSecret,
        async hasSecret(secretKey) {
          const response = await client.rpc.secrets[":key"].$get({ param: { key: secretKey } });

          return response.ok && (await response.json()).status === "set";
        },
      },
      integrationConfig,
    );

    if (input.enabledIntegrations.some((ref) => ref.kind === "module")) {
      emit({ kind: "module_issues", issues: moduleIssues });
    }

    const resourceLoader = new DefaultResourceLoader({
      cwd: botDir,
      agentDir,
      settingsManager,
      extensionFactories: [
        createSystemPromptExtension(),
        ...(await createMcpExtensions(input, fetchWithSecret, client)),
      ],
      noSkills: true,
      additionalSkillPaths: [
        builtinSkillsDir,
        ...input.enabledIntegrations.flatMap((ref) =>
          ref.kind === "skill"
            ? [join(input.integrationsDir, integrationPath(ref), "SKILL.md")]
            : [],
        ),
      ],
      appendSystemPrompt: await loadSystemPromptAppendix(input, integrationConfig, moduleIssues),
    });

    await resourceLoader.reload();
    const sessionManager = SessionManager.open(
      input.sessionFile,
      dirname(input.sessionFile),
      botDir,
    );

    if (input.leaf?.kind === "root") {
      sessionManager.resetLeaf();
    } else if (input.leaf?.kind === "entry") {
      sessionManager.branch(input.leaf.entryId);
    }

    const customTools = [
      ...createBuiltinTools(client, fetchWithSecret, botDir, agentDir, input.integrationsDir),
      createWebSearchTool(webSearchMode),
      ...moduleTools,
    ].filter((tool) => input.surface.kind === "app" || !WEB_ONLY_TOOL_NAMES.has(tool.name));

    const { session } = await createAgentSession({
      cwd: botDir,
      agentDir,
      model,
      ...(input.model.effort !== undefined ? { thinkingLevel: input.model.effort } : {}),
      modelRuntime,
      settingsManager,
      resourceLoader,
      sessionManager,
      customTools,
    });
    const previousFinishTurn = session.agent.finishTurn;

    session.agent.finishTurn = async (turn, signal) => {
      const decision = (await previousFinishTurn?.(turn, signal)) ?? undefined;

      if (decision?.action === "end") {
        return decision;
      }

      if (
        turn.toolResults.some(
          (result) => !result.isError && USER_HANDOFF_TOOL_NAMES.has(result.toolName),
        )
      ) {
        return { action: "end" };
      }

      return decision;
    };

    const unsubscribe = session.subscribe((event) => {
      const mapped = mapSessionEvent(event);

      if (mapped !== undefined) {
        emit(mapped);
      }
    });

    try {
      await session.bindExtensions({});
      restoreToolsFromCodemode(session, customTools);
      const prompt = formatTrigger(input);
      const images = await loadPromptImages(input.trigger);

      await session.prompt(prompt, images.length > 0 ? { images } : undefined);

      const lastAssistant = session.messages.findLast((message) => message.role === "assistant");

      if (lastAssistant?.stopReason === "error") {
        throw new Error(lastAssistant.errorMessage ?? "The model provider returned an error.");
      }

      emit({ kind: "turn_end", finalText: session.getLastAssistantText() ?? null });
    } finally {
      unsubscribe();

      if (session.extensionRunner?.hasHandlers("session_shutdown")) {
        await session.extensionRunner
          .emit({ type: "session_shutdown", reason: "quit" })
          .catch(() => undefined);
      }

      session.dispose();
    }
  } finally {
    await forwarder.close();
    await rm(agentDir, { recursive: true, force: true });
  }
}
