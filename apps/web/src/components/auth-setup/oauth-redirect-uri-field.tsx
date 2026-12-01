import { useId } from "react";
import { CodeBlockCopyButton } from "@tetherbox/ui/components/code-block";
import { Field, FieldLabel } from "@tetherbox/ui/components/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@tetherbox/ui/components/input-group";

export function OAuthRedirectUriField() {
  const inputId = useId();
  const redirectUri = `${window.location.origin}/api/oauth/callback`;

  return (
    <Field>
      <FieldLabel htmlFor={inputId} className="text-xs font-normal text-muted-foreground">
        Authorized redirect URI
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={inputId}
          value={redirectUri}
          readOnly
          className="font-mono text-xs text-muted-foreground"
          onFocus={(event) => event.currentTarget.select()}
        />
        <InputGroupAddon align="inline-end" className="has-[>button]:mr-0">
          <CodeBlockCopyButton value={redirectUri} />
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}
