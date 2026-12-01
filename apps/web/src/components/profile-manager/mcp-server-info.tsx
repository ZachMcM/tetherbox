import { useQuery } from "@tanstack/react-query";
import type { McpServer, McpStarter } from "@tetherbox/core/app";
import { startersQueryOptions } from "../../lib/queries.ts";
import { IntegrationIcon, McpIcon } from "../integration-icons.tsx";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";

export function useMcpStarters(): readonly McpStarter[] {
  const startersQuery = useQuery(startersQueryOptions);

  return (startersQuery.data?.starters ?? []).flatMap((starter) =>
    starter.kind === "mcp" ? [starter] : [],
  );
}

export function McpServerIcon({ starter }: { starter: McpStarter | undefined }) {
  return starter !== undefined ? (
    <IntegrationIcon integration={starter} />
  ) : (
    <McpIcon className="size-4 shrink-0 text-muted-foreground" />
  );
}

export function mcpServerDetail(server: McpServer): string {
  return server.description ?? new URL(server.url).host;
}

export function mcpConnectionBadge(connection: { loaded: boolean; connected: boolean }) {
  if (!connection.loaded) {
    return <StatusBadge status="pending">Checking…</StatusBadge>;
  }

  return connection.connected ? (
    <StatusBadge status="success">Connected</StatusBadge>
  ) : (
    <StatusBadge status="attention">Not connected</StatusBadge>
  );
}
