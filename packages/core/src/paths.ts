export const profileLayout = {
  memory: "MEMORY.md",
  memoryDir: "memory",
  cronDir: "cron",
  webhooksDir: "webhooks",
  artifactsDir: "artifacts",
} as const;

export function webhookPath<P extends string, N extends string>(
  profileId: P,
  name: N,
): `/hooks/${P}/${N}` {
  return `/hooks/${profileId}/${name}`;
}

export const integrationsLayout = {
  config: "config.json",
  skillsDir: "skills",
  modulesDir: "modules",
  moduleEntry: "index.ts",
  integrationManifest: "integration.json",
  mcpDir: "mcp",
} as const;
