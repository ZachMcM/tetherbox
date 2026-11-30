import type { McpAuthKind } from "@tetherbox/core/app";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";

type AuthKind = Exclude<McpAuthKind, "oauth-client">;

export function McpAuthKindSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: AuthKind;
  onChange: (kind: AuthKind) => void;
}) {
  return (
    <NativeSelect
      id={id}
      className="w-full"
      value={value}
      onChange={(event) => {
        const kind = event.target.value;

        if (kind === "oauth" || kind === "api-key") {
          onChange(kind);
        }
      }}
    >
      <NativeSelectOption value="oauth">Sign in</NativeSelectOption>
      <NativeSelectOption value="api-key">API key</NativeSelectOption>
    </NativeSelect>
  );
}
