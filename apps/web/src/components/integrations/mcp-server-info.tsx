import { useQuery } from "@tanstack/react-query";
import type { EntryName, McpServer, McpStarter } from "@tetherbox/core/app";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { cn } from "@tetherbox/ui/lib/utils";
import { startersQueryOptions } from "../../lib/queries.ts";
import { IntegrationIcon, McpIcon } from "../integration-icons.tsx";

export function useMcpStarters(): readonly McpStarter[] {
  const startersQuery = useQuery(startersQueryOptions);

  return (startersQuery.data?.starters ?? []).flatMap((starter) =>
    starter.kind === "mcp" ? [starter] : [],
  );
}

export function findMcpStarter(starters: readonly McpStarter[], name: EntryName) {
  return starters.find((starter) => starter.id === name);
}

export function McpServerIcon({
  starter,
  className,
}: {
  starter: McpStarter | undefined;
  className?: string | undefined;
}) {
  return starter !== undefined ? (
    <IntegrationIcon integration={starter} className={className} />
  ) : (
    <McpIcon className={cn("size-4 shrink-0 text-muted-foreground", className)} />
  );
}

export function mcpServerDetail(server: McpServer): string {
  return server.url;
}

export function mcpConnectionBadge(connection: {
  loaded: boolean;
  connected: boolean;
  error: Error | null;
}) {
  if (connection.error !== null && !connection.loaded) {
    return <StatusBadge status="error">Check failed</StatusBadge>;
  }

  if (!connection.loaded) {
    return <StatusBadge status="pending">Checking…</StatusBadge>;
  }

  return connection.connected ? (
    <StatusBadge status="success">Connected</StatusBadge>
  ) : (
    <StatusBadge status="attention">Not connected</StatusBadge>
  );
}
