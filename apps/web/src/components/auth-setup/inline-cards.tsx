import { useId, useState } from "react";
import {
  formatSecretInjection,
  hostnameSchema,
  type IntegrationConfig,
  type IntegrationSecret,
} from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { Field, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { describeSecretBinding } from "../../lib/auth-status.ts";
import { SettingRow } from "../settings/shared.tsx";
import { SecretValueForm, type SecretValueBinding } from "./secret-value-form.tsx";

function domainFromIntegrationConfig(
  integrationConfig: IntegrationConfig,
  ref: { readonly integrationId: string; readonly key: string } | undefined,
): string {
  if (ref === undefined) {
    return "";
  }

  const rawUrl = integrationConfig[ref.integrationId]?.[ref.key];

  if (rawUrl === undefined) {
    return "";
  }

  const parsed = URL.parse(rawUrl);

  if (parsed === null) {
    return "";
  }

  const host = parsed.hostname.toLowerCase();

  return hostnameSchema.safeParse(host).success ? host : "";
}

type StoredIntegrationSecret = Exclude<IntegrationSecret, { kind: "oauth" }>;

export function withSharedNote(description: string, sharedWith: readonly string[]): string {
  return sharedWith.length === 0
    ? description
    : `${description} · Also used by ${sharedWith.join(", ")}`;
}

function describeIntegrationSecretBinding(
  secret: StoredIntegrationSecret,
  derivedDomain: string,
): string {
  if (secret.kind === "fixed") {
    return describeSecretBinding(secret.binding);
  }

  const hostLabel = derivedDomain !== "" ? derivedDomain : secret.domainPlaceholder;

  return `${hostLabel} (${formatSecretInjection(secret.inject)})`;
}

function integrationSecretBinding(
  secret: StoredIntegrationSecret,
  domain: string,
): SecretValueBinding {
  if (secret.kind === "fixed") {
    return secret.binding;
  }

  const normalized = domain.trim().toLowerCase();

  return hostnameSchema.safeParse(normalized).success
    ? { kind: "proxy", domains: [normalized], inject: secret.inject }
    : { kind: "invalid", message: "Enter a valid hostname without scheme or path." };
}

export function IntegrationSecretInlineCard({
  secret,
  integrationConfig,
  isConfigured,
  sharedWith,
}: {
  secret: StoredIntegrationSecret;
  integrationConfig: IntegrationConfig;
  isConfigured: boolean;
  sharedWith: readonly string[];
}) {
  const domainId = useId();
  const derivedDomain =
    secret.kind === "prompt-domain"
      ? domainFromIntegrationConfig(integrationConfig, secret.fromConfigUrl)
      : "";
  const [customDomain, setCustomDomain] = useState<string | null>(null);
  const domain = customDomain ?? derivedDomain;

  const [replacing, setReplacing] = useState(false);

  return (
    <div>
      <SettingRow
        title={<span className="break-all font-mono">{secret.key}</span>}
        description={withSharedNote(describeIntegrationSecretBinding(secret, domain), sharedWith)}
        status={isConfigured ? <StatusBadge status="success">Set</StatusBadge> : undefined}
        control={
          isConfigured ? (
            <Button size="sm" variant="outline" onClick={() => setReplacing(!replacing)}>
              {replacing ? "Cancel" : "Replace"}
            </Button>
          ) : null
        }
      />
      {(!isConfigured || replacing) && (
        <div className="px-4 pb-3.5">
          <SecretValueForm
            secretKey={secret.key}
            binding={integrationSecretBinding(secret, domain)}
            onSaved={() => setReplacing(false)}
          >
            {secret.kind === "prompt-domain" && (
              <Field>
                <FieldLabel
                  htmlFor={domainId}
                  className="text-xs font-normal text-muted-foreground"
                >
                  {secret.domainPrompt}
                </FieldLabel>
                <Input
                  id={domainId}
                  placeholder={secret.domainPlaceholder}
                  value={domain}
                  onChange={(event) => setCustomDomain(event.target.value)}
                  required
                />
              </Field>
            )}
          </SecretValueForm>
        </div>
      )}
    </div>
  );
}
