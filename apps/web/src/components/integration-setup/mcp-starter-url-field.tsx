import type { McpStarterUrl } from "@tetherbox/core/app";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";

export function McpStarterUrlField({
  id,
  url,
  value,
  error,
  onChange,
}: {
  id: string;
  url: Extract<McpStarterUrl, { kind: "prompt" }>;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {url.prompt}
      </FieldLabel>
      <Input
        id={id}
        value={value}
        placeholder={url.placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== undefined}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
