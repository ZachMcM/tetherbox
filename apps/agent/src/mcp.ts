import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TSchema } from "typebox";
import {
  createToolSearchExtension,
  type AgentToolResult,
  type ExtensionAPI,
  type ExtensionFactory,
  type ToolAnnotations,
  type ToolDefinition,
  type ToolExposure,
} from "@earendil-works/pi-coding-agent";
import {
  createMcpResultSchema,
  createMcpToolName,
  JSON_RPC_ERROR_CODES,
  limitMcpContent,
  McpClient,
  McpError,
  mcpNamespace,
  mcpServerSummary,
  normalizeMcpInputSchema,
  StreamableHttpTransport,
  toMcpModelContent,
  type CallToolResult,
  type McpOutputSaver,
  type Tool as McpTool,
} from "@earendil-works/pi-mcp";
import {
  entryNameSchema,
  mcpElicitationResponseSchema,
  mcpFormElicitationParamsSchema,
  mcpSecretKey,
  mcpServerPath,
  mcpServerSchema,
  type EntryName,
  type InternalClient,
  type McpElicitationCreateInput,
  type McpElicitationResponse,
  type McpExposure,
  type McpServer,
  type ModuleContext,
  type TurnInput,
} from "@tetherbox/core";

const DEFAULT_STARTUP_WAIT_MS = 10_000;
const MCP_SERVERS_SECTION = "mcp_servers";
const MAX_SERVER_DESCRIPTION_CHARS = 250;
const MAX_SERVERS_SECTION_CHARS = 4096;
const CODEMODE_TOOL_NAME = "codemode";
const TOOL_SEARCH_TOOL_NAME = "tool_search";

export interface LoadedMcpServer {
  name: EntryName;
  config: McpServer;
}

export type RequestMcpElicitation = (
  input: McpElicitationCreateInput,
  signal: AbortSignal,
) => Promise<McpElicitationResponse>;

interface ConnectedServer {
  entry: LoadedMcpServer;
  client?: McpClient;
  tools: McpTool[];
  instructions?: string;
  ready?: Promise<void>;
}

async function readJsonFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return undefined;
  }
}

async function loadMcpServers({
  integrationsDir,
  enabledIntegrations,
}: Pick<TurnInput, "integrationsDir" | "enabledIntegrations">): Promise<LoadedMcpServer[]> {
  const servers: LoadedMcpServer[] = [];

  for (const ref of enabledIntegrations) {
    if (ref.kind !== "mcp") {
      continue;
    }

    const path = join(integrationsDir, mcpServerPath(ref.name));
    const parsed = mcpServerSchema.safeParse(await readJsonFile(path));

    if (!parsed.success) {
      continue;
    }

    servers.push({
      name: entryNameSchema.parse(ref.name),
      config: parsed.data,
    });
  }

  return servers;
}

function toToolExposure(exposure: McpExposure): ToolExposure {
  return exposure === "codemode" ? "deferred" : exposure;
}

function getToolExposure(config: McpServer, toolName: string): McpExposure {
  return config.toolExposure?.[toolName] ?? config.exposure;
}

function configuredExposures(config: McpServer): Set<McpExposure> {
  return new Set([config.exposure, ...Object.values(config.toolExposure ?? {})]);
}

function hasDirectTools(config: McpServer): boolean {
  return configuredExposures(config).has("direct");
}

function hasIndirectTools(config: McpServer): boolean {
  const exposures = configuredExposures(config);

  return exposures.has("codemode") || exposures.has("deferred");
}

function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }

  return max <= 1 ? "" : `${text.slice(0, max - 1).trimEnd()}…`;
}

function omittedServersLine(count: number): string[] {
  return count > 0
    ? [`- … ${count} more server${count === 1 ? "" : "s"}; find their tools with searchTools()`]
    : [];
}

function renderServersSection(servers: readonly ConnectedServer[]): string | undefined {
  const listed = servers
    .filter((server) => hasIndirectTools(server.entry.config))
    .toSorted((a, b) => a.entry.name.localeCompare(b.entry.name));

  if (listed.length === 0) {
    return undefined;
  }

  const reaches = listed.map((server) =>
    configuredExposures(server.entry.config).has("codemode") ? "codemode" : "tool_search",
  );
  const reachSet = new Set(reaches);
  let intro = "MCP servers whose tools are not declared to you.";

  if (reachSet.has("codemode")) {
    intro += " Call the tools of `codemode` servers from codemode scripts.";
  }

  if (reachSet.has("tool_search")) {
    intro += " Load the tools of `tool_search` servers with `tool_search`.";
  }

  const heads = listed.map(
    (server, index) => `- ${mcpNamespace(server.entry.name)} (${reaches[index]})`,
  );
  const size = (kept: number) =>
    [intro, ...heads.slice(0, kept), ...omittedServersLine(listed.length - kept)].join("\n").length;

  let kept = listed.length;

  while (kept > 0 && size(kept) > MAX_SERVERS_SECTION_CHARS) {
    kept -= 1;
  }

  const perServer =
    kept === 0
      ? 0
      : Math.min(
          MAX_SERVER_DESCRIPTION_CHARS,
          Math.floor((MAX_SERVERS_SECTION_CHARS - size(kept)) / kept) - 2,
        );
  const lines = listed.slice(0, kept).map((server, index) => {
    const summary =
      perServer > 0
        ? truncate(
            mcpServerSummary(server.entry.config.description, server.instructions),
            perServer,
          )
        : "";

    return summary !== "" ? `${heads[index]}: ${summary}` : (heads[index] ?? "");
  });

  return [intro, ...lines, ...omittedServersLine(listed.length - kept)].join("\n");
}

function reachesServer(reach: "all" | readonly string[], serverName: string): boolean {
  if (reach === "all") {
    return true;
  }

  const namespace = mcpNamespace(serverName);

  return reach.some((word) => word.includes(namespace));
}

function toToolAnnotations(tool: McpTool): ToolAnnotations | undefined {
  const annotations: ToolAnnotations = {};

  if (typeof tool.annotations?.readOnlyHint === "boolean") {
    annotations.readOnlyHint = tool.annotations.readOnlyHint;
  }

  if (typeof tool.annotations?.destructiveHint === "boolean") {
    annotations.destructiveHint = tool.annotations.destructiveHint;
  }

  if (typeof tool.annotations?.idempotentHint === "boolean") {
    annotations.idempotentHint = tool.annotations.idempotentHint;
  }

  if (typeof tool.annotations?.openWorldHint === "boolean") {
    annotations.openWorldHint = tool.annotations.openWorldHint;
  }

  return Object.keys(annotations).length > 0 ? annotations : undefined;
}

function createTempOutputSaver(): McpOutputSaver {
  let outputDir: Promise<string> | undefined;

  return async (data, extension) => {
    outputDir ??= mkdtemp(join(tmpdir(), "tetherbox-mcp-"));
    const filePath = join(await outputDir, `${randomUUID()}.${extension}`);

    await writeFile(filePath, data);

    return filePath;
  };
}

async function convertCallToolResult(
  serverName: string,
  toolName: string,
  result: CallToolResult,
  saveOutput: McpOutputSaver,
): Promise<AgentToolResult<{ server: string; tool: string; fullOutputPath?: string }>> {
  const converted = await toMcpModelContent(serverName, result, { saveOutput });
  const hasText = converted.some((block) => block.type === "text" && block.text !== "");

  if (result.isError && !hasText) {
    converted.push({ type: "text", text: `MCP tool ${serverName}/${toolName} returned an error` });
  }

  const { content, fullOutputPath } = await limitMcpContent(converted, saveOutput);
  const { _meta: _ignored, ...scriptResult } = result;

  return {
    content,
    details: {
      server: serverName,
      tool: toolName,
      ...(fullOutputPath !== undefined ? { fullOutputPath } : {}),
    },
    structuredContent: scriptResult as unknown as NonNullable<
      AgentToolResult<unknown>["structuredContent"]
    >,
    ...(result.isError ? { isError: true } : {}),
  };
}

export function createElicitationClient(
  server: LoadedMcpServer,
  requestElicitation: RequestMcpElicitation,
): McpClient {
  const client = new McpClient({
    name: "tetherbox",
    version: "1.0.0",
    protocol: server.config.protocol ?? "auto",
    capabilities: {
      elicitation: {
        form: {},
      },
    },
  });

  client.setRequestHandler("elicitation/create", async (params, { signal }) => {
    const parsed = mcpFormElicitationParamsSchema.safeParse(params);

    if (!parsed.success) {
      throw new McpError(
        JSON_RPC_ERROR_CODES.invalidParams,
        `Unsupported elicitation request: ${parsed.error.message}`,
      );
    }

    return requestElicitation(
      {
        serverName: server.name,
        message: parsed.data.message,
        requestedSchema: parsed.data.requestedSchema,
      },
      signal,
    );
  });

  return client;
}

export function createDaemonElicitationRequester(
  internalClient: InternalClient,
): RequestMcpElicitation {
  return async (input, signal) => {
    const response = await internalClient.rpc.elicitations.$post(
      { json: input },
      { init: { signal } },
    );

    if (!response.ok) {
      return { action: "cancel" };
    }

    const parsed = mcpElicitationResponseSchema.safeParse(await response.json());

    return parsed.success ? parsed.data : { action: "cancel" };
  };
}

export function createTetherboxMcpExtension({
  servers: configuredServers,
  fetchWithSecret,
  requestElicitation,
}: {
  servers: readonly LoadedMcpServer[];
  fetchWithSecret: ModuleContext["fetchWithSecret"];
  requestElicitation: RequestMcpElicitation;
}): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    const connected: ConnectedServer[] = configuredServers.map((entry) => ({
      entry,
      tools: [],
    }));
    const toolOwners = new Map<string, string>();
    const saveOutput = createTempOutputSaver();
    let waitedForStartup = false;

    const registerServerTools = (server: ConnectedServer) => {
      const serverName = server.entry.name;
      const description = server.entry.config.description?.trim();
      const namespace = {
        name: mcpNamespace(serverName),
        aliases: [serverName],
        ...(description !== undefined && description !== "" ? { description } : {}),
        ...(server.instructions !== undefined ? { instructions: server.instructions } : {}),
      };
      const currentNames = new Set<string>();
      const plain = [...new Set(server.tools.map((tool) => tool.name))].map((toolName) =>
        createMcpToolName(serverName, toolName),
      );

      for (const tool of server.tools) {
        const owner = `${serverName}\0${tool.name}`;
        const toolName = createMcpToolName(serverName, tool.name, (candidate) => {
          const existing = toolOwners.get(candidate);

          return (
            (existing !== undefined && existing !== owner) ||
            currentNames.has(candidate) ||
            plain.indexOf(candidate) !== plain.lastIndexOf(candidate)
          );
        });

        toolOwners.set(toolName, owner);
        currentNames.add(toolName);

        const annotations = toToolAnnotations(tool);
        const title = tool.title ?? tool.annotations?.title;
        const definition: ToolDefinition<TSchema> = {
          name: toolName,
          label: `${serverName}/${tool.name}`,
          description:
            tool.description?.trim() || title || `MCP tool ${tool.name} from server ${serverName}`,
          parameters: normalizeMcpInputSchema(tool.inputSchema) as unknown as TSchema,
          outputSchema: createMcpResultSchema(tool.outputSchema) as unknown as TSchema,
          exposure: toToolExposure(getToolExposure(server.entry.config, tool.name)),
          namespace,
          ...(annotations !== undefined ? { annotations } : {}),
          async execute(_toolCallId, params, signal, onUpdate) {
            if (server.client === undefined) {
              throw new Error(`MCP server "${serverName}" is not connected.`);
            }

            const args =
              typeof params === "object" && params !== null && !Array.isArray(params)
                ? (params as Record<string, unknown>)
                : {};
            const result = await server.client.callTool(tool.name, args, {
              ...(signal !== undefined ? { signal } : {}),
              onProgress: (progress) => {
                const total = progress.total === undefined ? "" : `/${progress.total}`;
                const text = progress.message ?? `Progress ${progress.progress}${total}`;

                onUpdate?.({
                  content: [{ type: "text", text }],
                  details: { server: serverName, tool: tool.name },
                });
              },
            });

            return convertCallToolResult(serverName, tool.name, result, saveOutput);
          },
        };

        pi.registerTool(definition);
      }
    };

    const ensureDiscoveryActive = () => {
      const exposures = new Set<McpExposure>();

      for (const server of connected) {
        for (const exposure of configuredExposures(server.entry.config)) {
          exposures.add(exposure);
        }
      }

      const tools = pi.getAllTools();
      const hasReachingTool = (name: string) =>
        tools.some((tool) => tool.name === name && tool.reachesTools);
      const active = pi.getActiveTools();
      const activate: string[] = [];

      if (
        exposures.has("codemode") &&
        hasReachingTool(CODEMODE_TOOL_NAME) &&
        !active.includes(CODEMODE_TOOL_NAME)
      ) {
        activate.push(CODEMODE_TOOL_NAME);
      }

      if (
        exposures.has("deferred") &&
        hasReachingTool(TOOL_SEARCH_TOOL_NAME) &&
        !active.includes(TOOL_SEARCH_TOOL_NAME)
      ) {
        activate.push(TOOL_SEARCH_TOOL_NAME);
      }

      if (activate.length > 0) {
        pi.setActiveTools([...active, ...activate]);
      }
    };

    pi.on("session_start", () => {
      waitedForStartup = false;
      ensureDiscoveryActive();

      for (const server of connected) {
        server.ready = (async () => {
          const client = createElicitationClient(server.entry, requestElicitation);
          const secretKey = mcpSecretKey(server.entry.name);
          const transport = new StreamableHttpTransport({
            url: server.entry.config.url,
            fetch: (request, init) => fetchWithSecret(secretKey, request, init),
          });

          try {
            await client.connect(transport);
            const tools = client.serverCapabilities?.tools ? await client.listTools() : [];

            server.client = client;
            server.tools = tools;
            const instructions = client.instructions?.trim();

            if (instructions !== undefined && instructions !== "") {
              server.instructions = instructions;
            }

            registerServerTools(server);
          } catch (error) {
            await client.close().catch(() => undefined);
            console.error(`MCP server "${server.entry.name}" failed to connect:`, error);
          }
        })();
      }
    });

    pi.on("before_agent_start", async (event) => {
      if (!waitedForStartup) {
        waitedForStartup = true;
        const directReady = connected.flatMap((server) =>
          hasDirectTools(server.entry.config) && server.ready !== undefined ? [server.ready] : [],
        );

        if (directReady.length > 0) {
          let timer: ReturnType<typeof setTimeout> | undefined;

          await Promise.race([
            Promise.all(directReady),
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, DEFAULT_STARTUP_WAIT_MS);
            }),
          ]);
          clearTimeout(timer);
        }
      }

      const section = renderServersSection(connected);

      if (section !== undefined) {
        event.systemPromptOptions.sections[MCP_SERVERS_SECTION] = section;
      } else {
        delete event.systemPromptOptions.sections[MCP_SERVERS_SECTION];
      }
    });

    pi.on("tool_call", async (event, ctx) => {
      const tool = pi.getAllTools().find((candidate) => candidate.name === event.toolName);

      if (tool === undefined) {
        return;
      }

      const readyServers = connected.filter((server) => server.ready !== undefined);

      if (readyServers.length === 0) {
        return;
      }

      const reach = tool.reachesTools?.(event.input);
      let waiting: ConnectedServer[] = [];

      if (reach !== undefined) {
        waiting = readyServers.filter((server) => reachesServer(reach, server.entry.name));
      } else {
        const owner = toolOwners.get(event.toolName)?.split("\0", 1)[0];

        waiting = readyServers.filter((server) => server.entry.name === owner);
      }

      if (waiting.length === 0) {
        return;
      }

      await Promise.race([
        Promise.all(waiting.map((server) => server.ready)),
        new Promise<void>((resolve) => {
          if (ctx.signal?.aborted) {
            resolve();

            return;
          }

          ctx.signal?.addEventListener("abort", () => resolve(), { once: true });
        }),
      ]);
    });

    pi.on("session_shutdown", async () => {
      await Promise.allSettled(connected.map((server) => server.client?.close()));
    });
  };
}

export async function createMcpExtensions(
  input: Pick<TurnInput, "integrationsDir" | "enabledIntegrations">,
  fetchWithSecret: ModuleContext["fetchWithSecret"],
  internalClient: InternalClient,
): Promise<ExtensionFactory[]> {
  const servers = await loadMcpServers(input);

  return [
    createToolSearchExtension(),
    createTetherboxMcpExtension({
      servers,
      fetchWithSecret,
      requestElicitation: createDaemonElicitationRequester(internalClient),
    }),
  ];
}
