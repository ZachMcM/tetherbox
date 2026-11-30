import { useState } from "react";
import {
  entryNameSchema,
  mcpServerSchema,
  type EntryName,
  type McpAuthKind,
  type McpServer,
} from "@tetherbox/core/app";
import { PlusIcon, ServerIcon, XIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { McpAuthKindSelect } from "../auth-setup/mcp-auth-kind-select.tsx";

export interface CustomMcpServer {
  name: EntryName;
  server: McpServer;
}

export function CustomMcpServerFields({
  idPrefix,
  servers,
  takenNames,
  onChange,
}: {
  idPrefix: string;
  servers: readonly CustomMcpServer[];
  takenNames: ReadonlySet<string>;
  onChange: (servers: CustomMcpServer[]) => void;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [authKind, setAuthKind] = useState<McpAuthKind>("oauth");
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const parsedName = entryNameSchema.safeParse(name.trim().toLowerCase());
    const parsedServer = mcpServerSchema.safeParse({ url: url.trim(), auth: { kind: authKind } });

    if (!parsedName.success) {
      setError("Name it with lowercase letters, numbers, and hyphens.");

      return;
    }

    if (takenNames.has(parsedName.data)) {
      setError(`${parsedName.data} is already an MCP server name here. Pick another.`);

      return;
    }

    if (!parsedServer.success) {
      setError(parsedServer.error.issues[0]?.message ?? "Enter an https:// server URL.");

      return;
    }

    setError(null);
    setName("");
    setUrl("");
    setAuthKind("oauth");
    onChange([...servers, { name: parsedName.data, server: parsedServer.data }]);
  };

  return (
    <div className="space-y-2">
      {servers.map((entry) => (
        <div
          key={entry.name}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"
        >
          <ServerIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <span className="font-medium">{entry.name}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {entry.server.url}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${entry.name}`}
            onClick={() => onChange(servers.filter((server) => server.name !== entry.name))}
          >
            <XIcon />
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Input
          id={`${idPrefix}-mcp-name`}
          aria-label="MCP server name"
          placeholder="name"
          className="w-32"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          id={`${idPrefix}-mcp-url`}
          aria-label="MCP server URL"
          placeholder="https://mcp.example.com/mcp"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
        <div className="w-56 shrink-0">
          <McpAuthKindSelect id={`${idPrefix}-mcp-auth`} value={authKind} onChange={setAuthKind} />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={add}>
          <PlusIcon data-icon="inline-start" />
          <span>Any MCP server</span>
        </Button>
      </div>
      {error !== null && <FieldError>{error}</FieldError>}
    </div>
  );
}
