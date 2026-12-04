import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  moduleToolResultSchema,
  integrationFromManifestSchema,
  integrationsLayout,
  integrationPath,
  type TurnInput,
  tetherboxModuleSchema,
  type ModuleContext,
  type ModuleToolResult,
  type IntegrationConfig,
  type TetherboxModule,
} from "@tetherbox/core";
import type { TSchema } from "typebox";
import { z } from "zod";

function toText(result: ModuleToolResult): string {
  return result.kind === "text" ? result.text : JSON.stringify(result.value, null, 2);
}

function toolName(module: TetherboxModule, tool: TetherboxModule["tools"][number]): string {
  return `${module.name}_${tool.name}`;
}

function adaptModule(module: TetherboxModule, ctx: ModuleContext): ToolDefinition[] {
  return module.tools.map((tool) => ({
    name: toolName(module, tool),
    label: `${module.name}: ${tool.name}`,
    exposure: "codemode",
    description: tool.description,
    parameters: tool.parameters as unknown as TSchema,
    async execute(_toolCallId, params) {
      const result = moduleToolResultSchema.parse(await tool.execute(params, ctx));

      return { content: [{ type: "text", text: toText(result) }], details: {} };
    },
  }));
}

function moduleDir(integrationsDir: string, id: string): string {
  return join(integrationsDir, integrationPath({ kind: "module", id }));
}

async function importModule(dir: string, { fresh }: { fresh: boolean }): Promise<TetherboxModule> {
  const url = new URL(pathToFileURL(join(dir, integrationsLayout.moduleEntry)));

  if (fresh) {
    url.searchParams.set("validate", `${Date.now()}-${Math.random()}`);
  }

  const imported: unknown = await import(url.href);
  const defaultExport =
    typeof imported === "object" && imported !== null && "default" in imported
      ? imported.default
      : undefined;

  return tetherboxModuleSchema.parse(defaultExport);
}

export type BaseModuleContext = Omit<ModuleContext, "config">;

export async function loadModules(
  {
    integrationsDir,
    enabledIntegrations,
  }: Pick<TurnInput, "integrationsDir" | "enabledIntegrations">,
  baseCtx: BaseModuleContext,
  integrationConfig: IntegrationConfig,
): Promise<ToolDefinition[]> {
  const tools: ToolDefinition[] = [];

  for (const ref of enabledIntegrations) {
    if (ref.kind !== "module") {
      continue;
    }

    try {
      const loaded = await importModule(moduleDir(integrationsDir, ref.id), { fresh: false });
      const ctx: ModuleContext = {
        ...baseCtx,
        config: Object.hasOwn(integrationConfig, ref.id) ? (integrationConfig[ref.id] ?? {}) : {},
      };

      // TODO: Report requiredSecrets that are missing.
      tools.push(...adaptModule(loaded, ctx));
    } catch (error) {
      // TODO: Surface module load errors to the agent so it can fix modules it wrote.
      console.error(`failed to load module ${ref.id}`, error);
    }
  }

  return tools;
}

export const moduleValidationSchema = z.discriminatedUnion("status", [
  z.object({
    id: z.string(),
    status: z.literal("loaded"),
    tools: z.array(z.string()),
    secretIssues: z.array(z.string()),
  }),
  z.object({
    id: z.string(),
    status: z.literal("failed"),
    error: z.string(),
  }),
]);

export type ModuleValidation = z.infer<typeof moduleValidationSchema>;

async function readManifestSecretKeys(dir: string, id: string): Promise<Set<string> | undefined> {
  try {
    const raw: unknown = JSON.parse(
      await readFile(join(dir, integrationsLayout.integrationManifest), "utf8"),
    );
    const parsed = integrationFromManifestSchema(id, "module").safeParse(raw);

    return parsed.success ? new Set(parsed.data.secrets.map((secret) => secret.key)) : undefined;
  } catch {
    return undefined;
  }
}

function secretIssues(
  requiredSecrets: readonly string[],
  manifestKeys: Set<string> | undefined,
): string[] {
  if (manifestKeys === undefined) {
    return [];
  }

  const required = new Set(requiredSecrets);

  return [
    ...[...required]
      .filter((key) => !manifestKeys.has(key))
      .map(
        (key) =>
          `requiredSecrets lists ${key}, but ${integrationsLayout.integrationManifest} "secrets" does not declare it`,
      ),
    ...[...manifestKeys]
      .filter((key) => !required.has(key))
      .map(
        (key) =>
          `${integrationsLayout.integrationManifest} "secrets" declares ${key}, but requiredSecrets does not list it`,
      ),
  ];
}

function describeError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return `default export is not a TetherboxModule:\n${z.prettifyError(error)}`;
  }

  return error instanceof Error ? error.message : String(error);
}

async function listModuleIds(integrationsDir: string): Promise<string[]> {
  try {
    const entries = await readdir(join(integrationsDir, integrationsLayout.modulesDir), {
      withFileTypes: true,
    });

    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .toSorted();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

export async function validateModules(integrationsDir: string): Promise<ModuleValidation[]> {
  const results: ModuleValidation[] = [];

  for (const id of await listModuleIds(integrationsDir)) {
    const dir = moduleDir(integrationsDir, id);

    try {
      const module = await importModule(dir, { fresh: true });

      results.push({
        id,
        status: "loaded",
        tools: module.tools.map((tool) => toolName(module, tool)),
        secretIssues: secretIssues(module.requiredSecrets, await readManifestSecretKeys(dir, id)),
      });
    } catch (error) {
      results.push({ id, status: "failed", error: describeError(error) });
    }
  }

  return results;
}
