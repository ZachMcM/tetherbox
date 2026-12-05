import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Type, { type TSchema } from "typebox";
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
  McpHttpError,
  McpSessionExpiredError,
  mcpNamespace,
  mcpServerSummary,
  normalizeMcpInputSchema,
  STATELESS_PROTOCOL_VERSION,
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
const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const CALL_TOOL_TIMEOUT_MS = 11 * 60_000;
const GOOGLE_WORKSPACE_MCP_HOSTS = new Set([
  "gmailmcp.googleapis.com",
  "calendarmcp.googleapis.com",
  "drivemcp.googleapis.com",
]);
const CONNECT_RETRY_DELAYS_MS = [250, 1_000] as const;
const MCP_SERVERS_SECTION = "mcp_servers";
const MAX_SERVER_DESCRIPTION_CHARS = 250;
const MAX_SERVERS_SECTION_CHARS = 4096;
const CODEMODE_TOOL_NAME = "codemode";
const TOOL_SEARCH_TOOL_NAME = "tool_search";
const LIST_MCP_RESOURCES_TOOL = "list_mcp_resources";
const LIST_MCP_RESOURCE_TEMPLATES_TOOL = "list_mcp_resource_templates";
const READ_MCP_RESOURCE_TOOL = "read_mcp_resource";
const RESOURCE_TOOL_NAMES = new Set<string>([
  LIST_MCP_RESOURCES_TOOL,
  LIST_MCP_RESOURCE_TEMPLATES_TOOL,
  READ_MCP_RESOURCE_TOOL,
]);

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
  client?: McpClient | undefined;
  opening?: Promise<McpClient> | undefined;
  tools: McpTool[];
  hasResources: boolean;
  instructions?: string;
  ready?: Promise<void>;
  inFlightToolCalls: number;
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

function isTransientHttpError(error: unknown): boolean {
  if (error instanceof McpHttpError) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }

  return error instanceof TypeError;
}

function sleep(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };

    signal.addEventListener("abort", onAbort, { once: true });
  });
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
    const suffix = extension.startsWith(".") ? extension : `.${extension}`;
    const filePath = join(await outputDir, `${randomUUID()}${suffix}`);

    await writeFile(filePath, data);

    return filePath;
  };
}

async function convertCallToolResult(
  serverName: string,
  toolName: string,
  result: CallToolResult,
  saveOutput: McpOutputSaver,
  readableResources: boolean,
): Promise<AgentToolResult<{ server: string; tool: string; fullOutputPath?: string }>> {
  const converted = await toMcpModelContent(serverName, result, {
    saveOutput,
    ...(readableResources ? { readResourceTool: READ_MCP_RESOURCE_TOOL } : {}),
  });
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

function abortElicitationSet(controllers: Set<AbortController>): void {
  for (const controller of controllers) {
    controller.abort();
  }

  controllers.clear();
}

function defaultMcpProtocol(url: string): "auto" | typeof STATELESS_PROTOCOL_VERSION {
  const { host, pathname } = new URL(url);

  // Google accepts legacy initialize but uses stateless MCP for Workspace approvals.
  if (
    GOOGLE_WORKSPACE_MCP_HOSTS.has(host) &&
    (pathname === "/mcp/v1" || pathname === "/mcp/v1self")
  ) {
    return STATELESS_PROTOCOL_VERSION;
  }

  return "auto";
}

export function createElicitationClient(
  server: LoadedMcpServer,
  requestElicitation: RequestMcpElicitation,
  activeElicitations: Set<AbortController> = new Set(),
): McpClient {
  const client = new McpClient({
    name: "tetherbox",
    version: "1.0.0",
    protocol: server.config.protocol ?? defaultMcpProtocol(server.config.url),
    requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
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

    const controller = new AbortController();

    activeElicitations.add(controller);

    const combinedSignal = AbortSignal.any([signal, controller.signal]);

    try {
      return await requestElicitation(
        {
          serverName: server.name,
          message: parsed.data.message,
          requestedSchema: parsed.data.requestedSchema,
        },
        combinedSignal,
      );
    } finally {
      activeElicitations.delete(controller);
    }
  });

  client.onClose(() => {
    abortElicitationSet(activeElicitations);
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
      hasResources: false,
      inFlightToolCalls: 0,
    }));
    const toolOwners = new Map<string, string>();
    const saveOutput = createTempOutputSaver();
    const inFlightClients = new Set<McpClient>();
    const clientElicitations = new WeakMap<McpClient, Set<AbortController>>();
    let shutdownController = new AbortController();
    let waitedForStartup = false;
    let resourceToolsExposure: McpExposure | undefined;

    const connectClientOnce = async (server: ConnectedServer): Promise<McpClient> => {
      const elicitations = new Set<AbortController>();
      const client = createElicitationClient(server.entry, requestElicitation, elicitations);

      clientElicitations.set(client, elicitations);
      const secretKey = mcpSecretKey(server.entry.name);
      const transport = new StreamableHttpTransport({
        url: server.entry.config.url,
        fetch: (request, init) => fetchWithSecret(secretKey, request, init),
      });

      inFlightClients.add(client);

      try {
        await client.connect(transport);

        if (shutdownController.signal.aborted) {
          throw new Error("MCP extension shut down while connecting");
        }

        const tools = client.serverCapabilities?.tools ? await client.listTools() : [];

        if (shutdownController.signal.aborted) {
          throw new Error("MCP extension shut down while listing tools");
        }

        server.client = client;
        server.tools = tools;
        server.hasResources = client.serverCapabilities?.resources !== undefined;
        const instructions = client.instructions?.trim();

        if (instructions !== undefined && instructions !== "") {
          server.instructions = instructions;
        }

        registerServerTools(server);

        return client;
      } catch (error) {
        await client.close().catch(() => undefined);
        throw error;
      } finally {
        inFlightClients.delete(client);
      }
    };

    const openServer = (server: ConnectedServer): Promise<McpClient> => {
      if (shutdownController.signal.aborted) {
        return Promise.reject(new Error("MCP extension shut down"));
      }

      if (server.client !== undefined && server.client.connectionState === "connected") {
        return Promise.resolve(server.client);
      }

      if (server.opening !== undefined) {
        return server.opening;
      }

      const previous = server.client;

      server.client = undefined;

      const opening = (async () => {
        if (previous !== undefined) {
          await previous.close().catch(() => undefined);
        }

        let lastError: unknown;

        for (let attempt = 0; attempt <= CONNECT_RETRY_DELAYS_MS.length; attempt += 1) {
          if (shutdownController.signal.aborted) {
            throw new Error("MCP extension shut down");
          }

          try {
            return await connectClientOnce(server);
          } catch (error) {
            lastError = error;

            const delay = CONNECT_RETRY_DELAYS_MS[attempt];

            if (delay === undefined || !isTransientHttpError(error)) {
              throw error;
            }

            if (!(await sleep(delay, shutdownController.signal))) {
              throw error;
            }
          }
        }

        throw lastError;
      })().finally(() => {
        if (server.opening === opening) {
          server.opening = undefined;
        }
      });

      server.opening = opening;

      return opening;
    };

    const withClient = async <T>(
      server: ConnectedServer,
      action: (client: McpClient) => Promise<T>,
      { retryOnTransient = false }: { retryOnTransient?: boolean } = {},
    ): Promise<T> => {
      const client = await openServer(server);

      try {
        return await action(client);
      } catch (error) {
        const shouldRetry =
          error instanceof McpSessionExpiredError ||
          (retryOnTransient && isTransientHttpError(error));

        if (!shouldRetry || shutdownController.signal.aborted) {
          throw error;
        }

        if (server.client === client) {
          server.client = undefined;
        }

        await client.close().catch(() => undefined);
        const freshClient = await openServer(server);

        return action(freshClient);
      }
    };

    const resourceServers = () =>
      connected.filter(
        (server) => server.hasResources && server.entry.config.exposure !== "hidden",
      );

    const syncResourceTools = () => {
      const exposures = new Set(resourceServers().map((server) => server.entry.config.exposure));
      const next: McpExposure =
        (["direct", "codemode", "deferred"] as const).find((candidate) =>
          exposures.has(candidate),
        ) ?? "hidden";

      if (
        next === resourceToolsExposure ||
        (resourceToolsExposure === undefined && next === "hidden")
      ) {
        return;
      }

      const wasDirect = resourceToolsExposure === "direct";

      resourceToolsExposure = next;
      const exposure = toToolExposure(next);

      const listResourcesTool: ToolDefinition<TSchema> = {
        name: LIST_MCP_RESOURCES_TOOL,
        label: LIST_MCP_RESOURCES_TOOL,
        description: "List resources exposed by connected MCP servers.",
        parameters: Type.Object({
          server: Type.Optional(Type.String({ description: "Optional MCP server name." })),
          cursor: Type.Optional(Type.String({ description: "Pagination cursor." })),
        }) as unknown as TSchema,
        exposure,
        annotations: { readOnlyHint: true },
        async execute(_toolCallId, params, signal) {
          const { server: serverName, cursor } = (params ?? {}) as {
            server?: string;
            cursor?: string;
          };

          if (cursor !== undefined && serverName === undefined) {
            throw new Error("A server name is required when passing a pagination cursor.");
          }

          const targets =
            serverName !== undefined
              ? resourceServers().filter((entry) => entry.entry.name === serverName)
              : resourceServers();

          if (serverName !== undefined && targets.length === 0) {
            throw new Error(`MCP server "${serverName}" has no readable resources.`);
          }

          const settled = await Promise.allSettled(
            targets.map(async (target) => ({
              server: target.entry.name,
              ...(cursor !== undefined
                ? await withClient(
                    target,
                    (client) =>
                      client.listResourcesPage(cursor, signal !== undefined ? { signal } : {}),
                    { retryOnTransient: true },
                  )
                : {
                    resources: await withClient(
                      target,
                      (client) => client.listResources(signal !== undefined ? { signal } : {}),
                      { retryOnTransient: true },
                    ),
                  }),
            })),
          );
          const results = settled.map((outcome, index) =>
            outcome.status === "fulfilled"
              ? outcome.value
              : {
                  server: targets[index]?.entry.name ?? "unknown",
                  error:
                    outcome.reason instanceof Error
                      ? outcome.reason.message
                      : String(outcome.reason),
                },
          );
          const { content, fullOutputPath } = await limitMcpContent(
            [{ type: "text", text: JSON.stringify(results, null, 2) }],
            saveOutput,
          );

          return {
            content,
            details: {
              servers: targets.map((target) => target.entry.name),
              ...(fullOutputPath !== undefined ? { fullOutputPath } : {}),
            },
          };
        },
      };

      const listTemplatesTool: ToolDefinition<TSchema> = {
        name: LIST_MCP_RESOURCE_TEMPLATES_TOOL,
        label: LIST_MCP_RESOURCE_TEMPLATES_TOOL,
        description: "List resource templates exposed by connected MCP servers.",
        parameters: Type.Object({
          server: Type.Optional(Type.String({ description: "Optional MCP server name." })),
          cursor: Type.Optional(Type.String({ description: "Pagination cursor." })),
        }) as unknown as TSchema,
        exposure,
        annotations: { readOnlyHint: true },
        async execute(_toolCallId, params, signal) {
          const { server: serverName, cursor } = (params ?? {}) as {
            server?: string;
            cursor?: string;
          };

          if (cursor !== undefined && serverName === undefined) {
            throw new Error("A server name is required when passing a pagination cursor.");
          }

          const targets =
            serverName !== undefined
              ? resourceServers().filter((entry) => entry.entry.name === serverName)
              : resourceServers();

          if (serverName !== undefined && targets.length === 0) {
            throw new Error(`MCP server "${serverName}" has no readable resources.`);
          }

          const settled = await Promise.allSettled(
            targets.map(async (target) => ({
              server: target.entry.name,
              ...(cursor !== undefined
                ? await withClient(
                    target,
                    (client) =>
                      client.listResourceTemplatesPage(
                        cursor,
                        signal !== undefined ? { signal } : {},
                      ),
                    { retryOnTransient: true },
                  )
                : {
                    resourceTemplates: await withClient(
                      target,
                      (client) =>
                        client.listResourceTemplates(signal !== undefined ? { signal } : {}),
                      { retryOnTransient: true },
                    ),
                  }),
            })),
          );
          const results = settled.map((outcome, index) =>
            outcome.status === "fulfilled"
              ? outcome.value
              : {
                  server: targets[index]?.entry.name ?? "unknown",
                  error:
                    outcome.reason instanceof Error
                      ? outcome.reason.message
                      : String(outcome.reason),
                },
          );
          const { content, fullOutputPath } = await limitMcpContent(
            [{ type: "text", text: JSON.stringify(results, null, 2) }],
            saveOutput,
          );

          return {
            content,
            details: {
              servers: targets.map((target) => target.entry.name),
              ...(fullOutputPath !== undefined ? { fullOutputPath } : {}),
            },
          };
        },
      };

      const readResourceTool: ToolDefinition<TSchema> = {
        name: READ_MCP_RESOURCE_TOOL,
        label: READ_MCP_RESOURCE_TOOL,
        description: "Read a resource URI from a connected MCP server.",
        parameters: Type.Object({
          server: Type.String({ description: "MCP server name." }),
          uri: Type.String({ description: "Resource URI to read." }),
        }) as unknown as TSchema,
        exposure,
        annotations: { readOnlyHint: true },
        async execute(_toolCallId, params, signal) {
          const { server: serverName, uri } = params as { server: string; uri: string };
          const target = resourceServers().find((entry) => entry.entry.name === serverName);

          if (target === undefined) {
            throw new Error(`MCP server "${serverName}" has no readable resources.`);
          }

          const result = await withClient(
            target,
            (client) => client.readResource(uri, signal !== undefined ? { signal } : {}),
            { retryOnTransient: true },
          );
          const blocks = result.contents.map((resource) => ({
            type: "resource" as const,
            resource,
          }));
          const converted = await toMcpModelContent(
            serverName,
            { content: blocks },
            { saveOutput, readResourceTool: READ_MCP_RESOURCE_TOOL },
          );
          const { content, fullOutputPath } = await limitMcpContent(converted, saveOutput);
          const contentsWithoutMeta = result.contents.map(({ _meta: _ignored, ...item }) => item);

          return {
            content,
            details: {
              server: serverName,
              uri,
              ...(fullOutputPath !== undefined ? { fullOutputPath } : {}),
            },
            structuredContent: {
              server: serverName,
              uri,
              contents: contentsWithoutMeta,
            } as unknown as NonNullable<AgentToolResult<unknown>["structuredContent"]>,
          };
        },
      };

      pi.registerTool(listResourcesTool);
      pi.registerTool(listTemplatesTool);
      pi.registerTool(readResourceTool);

      if (wasDirect && next !== "direct") {
        pi.setActiveTools(pi.getActiveTools().filter((name) => !RESOURCE_TOOL_NAMES.has(name)));
      }
    };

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
            const args =
              typeof params === "object" && params !== null && !Array.isArray(params)
                ? (params as Record<string, unknown>)
                : {};
            let usedClient: McpClient | undefined;

            server.inFlightToolCalls += 1;

            try {
              const result = await withClient(server, (client) => {
                usedClient = client;

                return client.callTool(tool.name, args, {
                  timeoutMs: CALL_TOOL_TIMEOUT_MS,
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
              });

              return convertCallToolResult(
                serverName,
                tool.name,
                result,
                saveOutput,
                server.hasResources,
              );
            } catch (error) {
              if (server.inFlightToolCalls === 1 && usedClient !== undefined) {
                const elicitations = clientElicitations.get(usedClient);

                if (elicitations !== undefined) {
                  abortElicitationSet(elicitations);
                }
              }

              throw error;
            } finally {
              server.inFlightToolCalls -= 1;
            }
          },
        };

        pi.registerTool(definition);
      }

      syncResourceTools();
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
      shutdownController = new AbortController();
      waitedForStartup = false;
      ensureDiscoveryActive();

      for (const server of connected) {
        server.ready = openServer(server).then(
          () => undefined,
          (error: unknown) => {
            if (!shutdownController.signal.aborted) {
              console.error(`MCP server "${server.entry.name}" failed to connect:`, error);
            }
          },
        );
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
      } else if (RESOURCE_TOOL_NAMES.has(tool.name)) {
        waiting = readyServers;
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
      shutdownController.abort();

      const clients = new Set<McpClient>(inFlightClients);

      for (const server of connected) {
        if (server.client !== undefined) {
          clients.add(server.client);
          server.client = undefined;
        }
      }

      for (const client of clients) {
        const elicitations = clientElicitations.get(client);

        if (elicitations !== undefined) {
          abortElicitationSet(elicitations);
        }
      }

      await Promise.allSettled([...clients].map((client) => client.close()));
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
