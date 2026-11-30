import {
  formatSecretInjection,
  mcpSecretKey,
  type EntryName,
  type LlmProvider,
  type LlmProviderStatus,
  type OAuthStatusEntry,
  type SecretBinding,
  type SecretKey,
  type SecretListEntry,
} from "@tetherbox/core/app";

export function findProviderApiKey(
  secrets: readonly SecretListEntry[],
  provider: LlmProvider,
): SecretKey | undefined {
  return secrets.find(
    (entry) => entry.binding.kind === "llm" && entry.binding.provider === provider,
  )?.key;
}

export function isProviderConnected(provider: LlmProviderStatus): boolean {
  return provider.hasApiKey || provider.oauthExpires !== undefined;
}

export type McpLogin = Extract<OAuthStatusEntry, { kind: "mcp" }>;

export function findMcpLogin(
  logins: readonly OAuthStatusEntry[],
  name: EntryName,
): McpLogin | undefined {
  const secretKey = mcpSecretKey(name);

  return logins.find(
    (entry): entry is McpLogin => entry.kind === "mcp" && entry.secretKey === secretKey,
  );
}

export function describeSecretBinding(binding: SecretBinding): string {
  switch (binding.kind) {
    case "daemon":
      return "Daemon-only";
    case "llm":
      return `LLM provider: ${binding.provider}`;
    case "proxy":
      return `${binding.domains.join(", ")} (${formatSecretInjection(binding.inject)})`;
    case "mcp-client":
      return `OAuth app for the MCP server at ${binding.host}`;
    default: {
      const exhaustive: never = binding;

      return exhaustive;
    }
  }
}
