import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  isApprovalElicitationSchema,
  parseMcpElicitationFields,
  resolveAutoApprovedElicitation,
  validateMcpElicitationContent,
  type McpElicitationContent,
  type McpElicitationField,
  type McpElicitationResponse,
  type McpElicitationStringFormat,
  type PendingMcpElicitation,
} from "@tetherbox/core/app";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, ShieldAlertIcon, XIcon } from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import { Input } from "@tetherbox/ui/components/input";
import { Label } from "@tetherbox/ui/components/label";
import { Switch } from "@tetherbox/ui/components/switch";
import { cn } from "@tetherbox/ui/lib/utils";
import { appClient, unwrapJson } from "../lib/api.ts";
import { integrationsQueryOptions, invalidateIntegrations } from "../lib/queries.ts";

type DraftFieldValue = string | boolean | string[];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function toDateTimeLocalValue(iso: string): string {
  const parsed = new Date(iso);

  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}T${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}`;
}

function fromDateTimeLocalValue(localValue: string): string | null {
  const parsed = new Date(localValue);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toISOString();
}

function initialDraftValues(
  fields: readonly McpElicitationField[],
): Record<string, DraftFieldValue> {
  const initial: Record<string, DraftFieldValue> = {};

  for (const field of fields) {
    switch (field.kind) {
      case "single_select":
        if (field.defaultValue !== undefined) {
          initial[field.name] = field.defaultValue;
        } else if (field.options.length === 1 && field.options[0] !== undefined) {
          initial[field.name] = field.options[0].value;
        } else {
          initial[field.name] = "";
        }

        break;
      case "multi_select":
        initial[field.name] = field.defaultValue ?? [];
        break;
      case "boolean":
        initial[field.name] = field.defaultValue ?? false;
        break;
      case "number":
        initial[field.name] = field.defaultValue !== undefined ? String(field.defaultValue) : "";
        break;
      case "string":
        if (field.defaultValue === undefined) {
          initial[field.name] = "";
        } else if (field.format === "date-time") {
          initial[field.name] = toDateTimeLocalValue(field.defaultValue);
        } else {
          initial[field.name] = field.defaultValue;
        }

        break;
      default: {
        const exhaustive: never = field;

        return exhaustive;
      }
    }
  }

  return initial;
}

function inputTypeForFormat(format: McpElicitationStringFormat | undefined): string {
  switch (format) {
    case "email":
      return "email";
    case "uri":
      return "url";
    case "date":
      return "date";
    case "date-time":
      return "datetime-local";
    default:
      return "text";
  }
}

function buildElicitationContent(
  fields: readonly McpElicitationField[],
  values: Readonly<Record<string, DraftFieldValue>>,
): { ok: true; content: McpElicitationContent } | { ok: false; error: string } {
  const content: McpElicitationContent = {};

  for (const field of fields) {
    const raw = values[field.name];

    switch (field.kind) {
      case "single_select": {
        const selected = typeof raw === "string" ? raw : "";

        if (selected !== "") {
          content[field.name] = selected;
        }

        break;
      }
      case "multi_select": {
        const selected = Array.isArray(raw) ? raw : [];

        if (selected.length > 0 || field.required) {
          content[field.name] = selected;
        }

        break;
      }
      case "boolean":
        content[field.name] = raw === true;
        break;
      case "number": {
        const text = typeof raw === "string" ? raw.trim() : "";

        if (text === "") {
          break;
        }

        const parsed = Number(text);

        if (!Number.isFinite(parsed)) {
          return { ok: false, error: `"${field.label}" must be a valid number.` };
        }

        content[field.name] = parsed;
        break;
      }
      case "string": {
        const text = typeof raw === "string" ? raw : "";

        if (text === "") {
          break;
        }

        if (field.format === "date-time") {
          const iso = fromDateTimeLocalValue(text);

          if (iso === null) {
            return { ok: false, error: `"${field.label}" must be a valid date and time.` };
          }

          content[field.name] = iso;
        } else {
          content[field.name] = text;
        }

        break;
      }
      default: {
        const exhaustive: never = field;

        return exhaustive;
      }
    }
  }

  return { ok: true, content };
}

function ElicitationFieldInput({
  field,
  value,
  disabled,
  onChange,
}: {
  field: McpElicitationField;
  value: DraftFieldValue | undefined;
  disabled: boolean;
  onChange: (next: DraftFieldValue) => void;
}) {
  const inputId = `mcp-elicitation-${field.name}`;

  switch (field.kind) {
    case "single_select": {
      const selectedValue = typeof value === "string" ? value : "";

      return (
        <div className="space-y-1.5">
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-2">
              <Label className="text-xs font-medium text-foreground">{field.label}</Label>
              {!field.required && <span className="text-xs text-muted-foreground">Optional</span>}
            </div>
            {field.description !== undefined && (
              <p className="text-xs text-muted-foreground">{field.description}</p>
            )}
          </div>
          <div role="radiogroup" aria-label={field.label} className="space-y-1">
            {field.options.map((option) => {
              const selected = selectedValue === option.value;

              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => onChange(option.value)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                    selected
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground hover:bg-accent/50",
                    disabled && "pointer-events-none opacity-50",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                      selected ? "border-primary bg-primary" : "border-muted-foreground/50",
                    )}
                  >
                    {selected && <span className="size-1.5 rounded-full bg-primary-foreground" />}
                  </span>
                  <span className="leading-snug">{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }
    case "multi_select": {
      const selectedValues = Array.isArray(value) ? value : [];

      return (
        <div className="space-y-1.5">
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-2">
              <Label className="text-xs font-medium text-foreground">{field.label}</Label>
              {!field.required && <span className="text-xs text-muted-foreground">Optional</span>}
            </div>
            {field.description !== undefined && (
              <p className="text-xs text-muted-foreground">{field.description}</p>
            )}
          </div>
          <div role="group" aria-label={field.label} className="space-y-1">
            {field.options.map((option) => {
              const selected = selectedValues.includes(option.value);

              return (
                <button
                  key={option.value}
                  type="button"
                  role="checkbox"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() =>
                    onChange(
                      selected
                        ? selectedValues.filter((item) => item !== option.value)
                        : [...selectedValues, option.value],
                    )
                  }
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                    selected
                      ? "bg-accent text-accent-foreground"
                      : "text-foreground hover:bg-accent/50",
                    disabled && "pointer-events-none opacity-50",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-muted-foreground/50",
                    )}
                  >
                    {selected && <CheckIcon className="size-3 stroke-[2.5]" />}
                  </span>
                  <span className="leading-snug">{option.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }
    case "boolean":
      return (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-accent/30 px-2.5 py-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <Label htmlFor={inputId} className="text-sm font-medium text-foreground">
              {field.label}
            </Label>
            {field.description !== undefined && (
              <p className="text-xs text-muted-foreground">{field.description}</p>
            )}
          </div>
          <Switch
            id={inputId}
            checked={value === true}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked)}
          />
        </div>
      );
    case "number":
      return (
        <div className="space-y-1.5">
          <div className="flex items-baseline gap-2">
            <Label htmlFor={inputId} className="text-xs font-medium text-foreground">
              {field.label}
            </Label>
            {!field.required && <span className="text-xs text-muted-foreground">Optional</span>}
          </div>
          {field.description !== undefined && (
            <p className="text-xs text-muted-foreground">{field.description}</p>
          )}
          <Input
            id={inputId}
            type="number"
            step={field.integer ? "1" : "any"}
            min={field.minimum}
            max={field.maximum}
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      );
    case "string":
      return (
        <div className="space-y-1.5">
          <div className="flex items-baseline gap-2">
            <Label htmlFor={inputId} className="text-xs font-medium text-foreground">
              {field.label}
            </Label>
            {!field.required && <span className="text-xs text-muted-foreground">Optional</span>}
          </div>
          {field.description !== undefined && (
            <p className="text-xs text-muted-foreground">{field.description}</p>
          )}
          <Input
            id={inputId}
            type={inputTypeForFormat(field.format)}
            minLength={field.minLength}
            maxLength={field.maxLength}
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
      );
    default: {
      const exhaustive: never = field;

      return exhaustive;
    }
  }
}

export function McpElicitationTray({
  sessionId,
  elicitation,
  pendingCount,
}: {
  sessionId: string;
  elicitation: PendingMcpElicitation;
  pendingCount: number;
}) {
  const queryClient = useQueryClient();
  const fields = useMemo(
    () => parseMcpElicitationFields(elicitation.requestedSchema),
    [elicitation.requestedSchema],
  );
  const [collapsed, setCollapsed] = useState(false);
  const [values, setValues] = useState<Record<string, DraftFieldValue>>(() =>
    initialDraftValues(fields),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const respondMutation = useMutation({
    mutationFn: async (response: McpElicitationResponse) =>
      unwrapJson(
        await appClient.sessions[":sessionId"].elicitations[":elicitationId"].$post({
          param: { sessionId, elicitationId: elicitation.id },
          json: response,
        }),
      ),
  });
  const alwaysAllowMutation = useMutation({
    mutationFn: async () => {
      const autoApproved = resolveAutoApprovedElicitation(elicitation.requestedSchema);

      if (autoApproved === null) {
        throw new Error("This request cannot be auto-approved.");
      }

      const integrations = await unwrapJson(
        await appClient.integrations.mcp[":name"]["elicitation-policy"].$put({
          param: { name: elicitation.serverName },
          json: { policy: "always_allow" },
        }),
      );

      queryClient.setQueryData(integrationsQueryOptions.queryKey, integrations);
      invalidateIntegrations(queryClient);

      return unwrapJson(
        await appClient.sessions[":sessionId"].elicitations[":elicitationId"].$post({
          param: { sessionId, elicitationId: elicitation.id },
          json: autoApproved,
        }),
      );
    },
  });

  const submitResponse = (response: McpElicitationResponse) => {
    setValidationError(null);
    alwaysAllowMutation.reset();
    respondMutation.mutate(response);
  };

  const handleAccept = (event: FormEvent) => {
    event.preventDefault();

    const built = buildElicitationContent(fields, values);

    if (!built.ok) {
      setValidationError(built.error);

      return;
    }

    const schemaError = validateMcpElicitationContent(elicitation.requestedSchema, built.content);

    if (schemaError !== null) {
      setValidationError(schemaError);

      return;
    }

    submitResponse({ action: "accept", content: built.content });
  };

  const submitting = respondMutation.isPending || alwaysAllowMutation.isPending;
  const displayedError =
    validationError ?? alwaysAllowMutation.error?.message ?? respondMutation.error?.message ?? null;
  const approvalLike = isApprovalElicitationSchema(elicitation.requestedSchema);
  const approveLabel = approvalLike ? "Approve" : "Submit";

  return (
    <form
      onSubmit={handleAccept}
      className="mx-3 rounded-t-2xl border border-b-0 border-border/80 bg-card text-card-foreground shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldAlertIcon className="size-3.5 shrink-0 text-amber-500" />
          <span className="truncate text-xs font-medium text-muted-foreground">
            {approvalLike ? "Approval required" : "Input requested"}
          </span>
          <Badge variant="secondary" className="shrink-0 font-mono text-[11px]">
            {elicitation.serverName}
          </Badge>
          {pendingCount > 1 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              +{pendingCount - 1} more
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={collapsed ? "Expand request" : "Collapse request"}
            onClick={() => setCollapsed((current) => !current)}
          >
            {collapsed ? (
              <ChevronUpIcon className="size-3.5" />
            ) : (
              <ChevronDownIcon className="size-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={submitting}
            aria-label="Cancel request"
            onClick={() => submitResponse({ action: "cancel" })}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {!collapsed && (
        <div className="space-y-3 px-4 pb-3.5">
          <p className="whitespace-pre-wrap text-sm font-medium leading-snug text-foreground">
            {elicitation.message}
          </p>

          {fields.length > 0 && (
            <div className="space-y-2.5">
              {fields.map((field) => (
                <ElicitationFieldInput
                  key={field.name}
                  field={field}
                  value={values[field.name]}
                  disabled={submitting}
                  onChange={(next) => {
                    setValidationError(null);
                    respondMutation.reset();
                    alwaysAllowMutation.reset();
                    setValues((previous) => ({ ...previous, [field.name]: next }));
                  }}
                />
              ))}
            </div>
          )}

          {displayedError !== null && <p className="text-xs text-destructive">{displayedError}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-full"
              disabled={submitting}
              onClick={() => submitResponse({ action: "cancel" })}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              disabled={submitting}
              onClick={() => submitResponse({ action: "decline" })}
            >
              Decline
            </Button>
            {approvalLike && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                disabled={submitting}
                onClick={() => {
                  setValidationError(null);
                  respondMutation.reset();
                  alwaysAllowMutation.mutate();
                }}
              >
                Always allow
              </Button>
            )}
            <Button type="submit" size="sm" className="rounded-full px-3.5" disabled={submitting}>
              {approveLabel}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
