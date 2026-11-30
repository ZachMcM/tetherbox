import { useState, type KeyboardEvent } from "react";
import {
  entryNameSchema,
  mcpServerSchema,
  type EntryName,
  type McpServer,
} from "@tetherbox/core/app";
import { PlusIcon, XIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { McpAuthKindSelect } from "../auth-setup/mcp-auth-kind-select.tsx";
import { McpIcon } from "../integration-icons.tsx";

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
  const [isAdding, setIsAdding] = useState(false);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {servers.map((entry) => (
          <CustomMcpServerTile
            key={entry.name}
            entry={entry}
            onRemove={() => onChange(servers.filter((server) => server.name !== entry.name))}
          />
        ))}
        {!isAdding && (
          <button
            type="button"
            onClick={() => setIsAdding(true)}
            className="flex items-center gap-2 rounded-lg border border-border p-2.5 text-left text-sm font-medium transition-colors outline-none hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <PlusIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            Custom MCP server
          </button>
        )}
      </div>
      {isAdding && (
        <AddCustomMcpServerPanel
          idPrefix={idPrefix}
          takenNames={takenNames}
          onAdd={(entry) => {
            onChange([...servers, entry]);
            setIsAdding(false);
          }}
          onCancel={() => setIsAdding(false)}
        />
      )}
    </div>
  );
}

function CustomMcpServerTile({
  entry,
  onRemove,
}: {
  entry: CustomMcpServer;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2.5 dark:border-primary/20 dark:bg-primary/10">
      <McpIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-sm" title={entry.server.url}>
        <span className="font-medium">{entry.name}</span>
        <span className="ml-1.5 text-muted-foreground">{new URL(entry.server.url).host}</span>
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="-my-1"
        aria-label={`Remove ${entry.name}`}
        onClick={onRemove}
      >
        <XIcon />
      </Button>
    </div>
  );
}

function AddCustomMcpServerPanel({
  idPrefix,
  takenNames,
  onAdd,
  onCancel,
}: {
  idPrefix: string;
  takenNames: ReadonlySet<string>;
  onAdd: (entry: CustomMcpServer) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [authKind, setAuthKind] = useState<"oauth" | "api-key">("oauth");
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

    onAdd({ name: parsedName.data, server: parsedServer.data });
  };

  const addOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="text-sm font-medium">Custom MCP server</div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-mcp-name`}>Name</FieldLabel>
          <Input
            id={`${idPrefix}-mcp-name`}
            placeholder="my-server"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={addOnEnter}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-mcp-url`}>Server URL</FieldLabel>
          <Input
            id={`${idPrefix}-mcp-url`}
            placeholder="https://mcp.example.com/mcp"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={addOnEnter}
          />
        </Field>
        <FieldDescription className="sm:col-span-2">
          Streamable HTTP only. SSE-only and stdio servers are not supported.
        </FieldDescription>
      </div>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-mcp-auth`}>Authentication</FieldLabel>
        <McpAuthKindSelect id={`${idPrefix}-mcp-auth`} value={authKind} onChange={setAuthKind} />
      </Field>
      {error !== null && <FieldError>{error}</FieldError>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={add}>
          Add server
        </Button>
      </div>
    </div>
  );
}
