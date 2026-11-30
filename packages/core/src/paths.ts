export const profileLayout = {
  config: "profile.json",
  memory: "MEMORY.md",
  memoryDir: "memory",
  skillsDir: "skills",
  modulesDir: "modules",
  moduleEntry: "index.ts",
  integrationManifest: "integration.json",
  cronDir: "cron",
  webhooksDir: "webhooks",
  mcpDir: "mcp",
  artifactsDir: "artifacts",
} as const;

export function webhookPath<P extends string, N extends string>(
  profileId: P,
  name: N,
): `/hooks/${P}/${N}` {
  return `/hooks/${profileId}/${name}`;
}
