import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { integrationConfigFieldSchemas, type IntegrationSummary } from "@tetherbox/core/app";
import { Field, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { integrationFieldKey } from "../../lib/integration-readiness.ts";
import { CliOutputLog } from "../cli-setup/cli-output-log.tsx";

type ConnectionState = "idle" | "checking" | "connected" | "failed";

/** A starter not yet added is checked by its definition; an added one in the profile's HOME. */
type ConnectionCheckTarget = { kind: "starter" } | { kind: "profile"; profileId: string };

const CHECK_DEBOUNCE_MS = 600;

export function IntegrationConfigFields({
  idPrefix,
  checkTarget,
  integration,
  values,
  fieldErrors,
  canTestConnection = true,
  onChange,
}: {
  idPrefix: string;
  checkTarget: ConnectionCheckTarget;
  integration: IntegrationSummary;
  values: Readonly<Record<string, string>>;
  fieldErrors: Readonly<Record<string, string>>;
  canTestConnection?: boolean;
  onChange: (fieldKey: string, value: string) => void;
}) {
  const valuesSignature = JSON.stringify(values);
  const [touchedFields, setTouchedFields] = useState<ReadonlySet<string>>(() => new Set());

  const checkMutation = useMutation({
    mutationFn: async (input: { signature: string; config: Record<string, string> }) => ({
      signature: input.signature,
      result: await unwrapJson(
        checkTarget.kind === "starter"
          ? await appClient.starters[":starterId"].check.$post({
              param: { starterId: integration.id },
              json: { config: input.config },
            })
          : await appClient.profiles[":profileId"].integrations[":kind"][":name"].check.$post({
              param: {
                profileId: checkTarget.profileId,
                kind: integration.kind,
                name: integration.id,
              },
              json: { config: input.config },
            }),
      ),
    }),
  });
  const runCheck = checkMutation.mutate;

  const allFieldsValid = integration.configFields.every(
    (field) => integrationConfigFieldSchemas[field.kind].safeParse(values[field.key] ?? "").success,
  );
  const shouldCheck = integration.hasConnectionCheck && allFieldsValid && canTestConnection;
  const isCurrentMutation = checkMutation.variables?.signature === valuesSignature;
  const activeCheck =
    checkMutation.data?.signature === valuesSignature ? checkMutation.data.result : null;
  const checkError =
    isCurrentMutation && checkMutation.error !== null
      ? checkMutation.error.message
      : activeCheck !== null && !activeCheck.ok
        ? activeCheck.error
        : null;

  const connectionState: ConnectionState = !shouldCheck
    ? "idle"
    : checkError !== null
      ? "failed"
      : activeCheck?.ok === true
        ? "connected"
        : "checking";

  useEffect(() => {
    if (!shouldCheck) {
      return;
    }

    const timer = setTimeout(() => {
      runCheck({ signature: valuesSignature, config: JSON.parse(valuesSignature) });
    }, CHECK_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [shouldCheck, valuesSignature, runCheck]);

  return (
    <div className="space-y-2.5">
      {integration.configFields.map((field) => {
        const key = integrationFieldKey(integration.id, field.key);
        const inputId = `${idPrefix}-cfg-${integration.id}-${field.key}`;
        const rawValue = values[field.key] ?? "";
        const liveValidation = touchedFields.has(field.key)
          ? integrationConfigFieldSchemas[field.kind].safeParse(rawValue)
          : null;
        const error =
          fieldErrors[key] ??
          (liveValidation !== null && !liveValidation.success
            ? (liveValidation.error.issues[0]?.message ?? "Invalid value")
            : undefined);

        return (
          <Field key={key}>
            <FieldLabel htmlFor={inputId} className="text-xs font-normal text-muted-foreground">
              {field.prompt}
            </FieldLabel>
            <Input
              id={inputId}
              value={rawValue}
              placeholder={field.placeholder}
              onChange={(event) => {
                setTouchedFields((prev) =>
                  prev.has(field.key) ? prev : new Set(prev).add(field.key),
                );
                onChange(field.key, event.target.value);
              }}
              aria-invalid={error !== undefined || connectionState === "failed"}
            />
            {error !== undefined && <FieldError>{error}</FieldError>}
          </Field>
        );
      })}
      {connectionState === "checking" && (
        <StatusBadge status="pending">Checking connection…</StatusBadge>
      )}
      {connectionState === "connected" && <StatusBadge status="success">Connected</StatusBadge>}
      {checkError !== null &&
        (checkError.includes("\n") ? (
          <CliOutputLog output={checkError} variant="error" />
        ) : (
          <FieldError>{checkError}</FieldError>
        ))}
    </div>
  );
}
