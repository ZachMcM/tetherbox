import { mcpAuthSchema, type McpAuthKind } from "@tetherbox/core/app";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";

const MCP_AUTH_KINDS = mcpAuthSchema.options.map((option) => option.shape.kind.value);

const MCP_AUTH_LABELS: Readonly<Record<McpAuthKind, string>> = {
  oauth: "Sign in (the server registers Tetherbox)",
  "oauth-client": "Sign in with my own OAuth app",
  "api-key": "API key",
};

export function McpAuthKindSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: McpAuthKind;
  onChange: (kind: McpAuthKind) => void;
}) {
  return (
    <NativeSelect
      id={id}
      className="w-full"
      value={value}
      onChange={(event) => {
        const kind = MCP_AUTH_KINDS.find((entry) => entry === event.target.value);

        if (kind !== undefined) {
          onChange(kind);
        }
      }}
    >
      {MCP_AUTH_KINDS.map((kind) => (
        <NativeSelectOption key={kind} value={kind}>
          {MCP_AUTH_LABELS[kind]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
