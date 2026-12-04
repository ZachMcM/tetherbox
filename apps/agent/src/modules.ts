import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  moduleToolResultSchema,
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

function toText(result: ModuleToolResult): string {
  return result.kind === "text" ? result.text : JSON.stringify(result.value, null, 2);
}

function adaptModule(module: TetherboxModule, ctx: ModuleContext): ToolDefinition[] {
  return module.tools.map((tool) => ({
    name: `${module.name}_${tool.name}`,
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

    const entry = pathToFileURL(
      join(integrationsDir, integrationPath(ref), integrationsLayout.moduleEntry),
    ).href;

    try {
      const imported: unknown = await import(entry);
      const defaultExport =
        typeof imported === "object" && imported !== null && "default" in imported
          ? imported.default
          : undefined;
      const loaded = tetherboxModuleSchema.parse(defaultExport);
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
