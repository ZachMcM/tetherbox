import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  secretInjectionSchema,
  secretKeySchema,
  type OAuthPresetSummary,
  type ProfileSecretBinding,
  type SecretInjection,
  type SecretListEntry,
} from "@tetherbox/core/app";
import { KeyRoundIcon, PlusIcon, Trash2Icon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@tetherbox/ui/components/alert-dialog";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { parseDomainsList } from "../../lib/lists.ts";
import {
  deleteSecret,
  invalidateSecretQueries,
  oauthPresetsQueryOptions,
  putSecret,
  secretListQueryOptions,
  type SecretScope,
} from "../../lib/queries.ts";
import { describeSecretBinding } from "../../lib/auth-status.ts";
import {
  OAUTH_PROVIDER_LABELS,
  OAuthPresetCredentialsForm,
} from "../auth-setup/oauth-preset-forms.tsx";
import { SectionHeader, SettingGroup, SettingRow } from "./shared.tsx";

export type SecretViewMode = { kind: "create" } | { kind: "edit"; entry: SecretListEntry };

type FormBindingKind = ProfileSecretBinding["kind"];

export function SecretFormView({
  scope,
  mode,
  onClose,
}: {
  scope: SecretScope;
  mode: SecretViewMode;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const existingBinding = mode.kind === "edit" ? mode.entry.binding : null;
  const existingProxy = existingBinding?.kind === "proxy" ? existingBinding : null;
  const [rawKey, setRawKey] = useState(mode.kind === "edit" ? mode.entry.key : "");
  const [value, setValue] = useState("");
  const [bindingKind, setBindingKind] = useState<FormBindingKind>(
    scope.kind === "vm" || existingBinding?.kind === "daemon" ? "daemon" : "proxy",
  );
  const [domainsText, setDomainsText] = useState(existingProxy?.domains.join(", ") ?? "");
  const [injectKind, setInjectKind] = useState<SecretInjection["kind"]>(
    existingProxy?.inject.kind ?? "bearer",
  );
  const [injectName, setInjectName] = useState(
    existingProxy !== null && existingProxy.inject.kind !== "bearer"
      ? existingProxy.inject.name
      : "",
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (input: { key: string; value: string; binding: ProfileSecretBinding }) =>
      putSecret(scope, input),
    onSuccess: () => {
      invalidateSecretQueries(queryClient, scope);
      onClose();
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const parsedKey = secretKeySchema.safeParse(rawKey.trim().toUpperCase());

    if (!parsedKey.success) {
      setValidationError(
        "Secret key must start with A-Z and contain only uppercase letters, numbers, and underscores.",
      );

      return;
    }

    const trimmedValue = value.trim();

    if (trimmedValue === "") {
      setValidationError("A secret value is required.");

      return;
    }

    let binding: ProfileSecretBinding;

    switch (bindingKind) {
      case "daemon":
        binding = { kind: "daemon" };
        break;
      case "proxy": {
        const parsedDomains = parseDomainsList(domainsText);

        if (!parsedDomains.ok) {
          setValidationError(parsedDomains.error);

          return;
        }

        const rawInject =
          injectKind === "bearer"
            ? { kind: "bearer" as const }
            : { kind: injectKind, name: injectName.trim() };
        const parsedInject = secretInjectionSchema.safeParse(rawInject);

        if (!parsedInject.success) {
          setValidationError(
            injectKind === "header"
              ? "Enter a valid HTTP header name (for example Authorization or X-Api-Key)."
              : "Enter a valid query parameter name.",
          );

          return;
        }

        binding = { kind: "proxy", domains: parsedDomains.domains, inject: parsedInject.data };
        break;
      }
      default: {
        const exhaustive: never = bindingKind;

        return exhaustive;
      }
    }

    setValidationError(null);
    mutation.mutate({ key: parsedKey.data, value: trimmedValue, binding });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        onBack={onClose}
        title={mode.kind === "create" ? "Add secret" : `Update ${mode.entry.key}`}
        description={
          scope.kind === "vm"
            ? "VM-wide secrets are daemon-only, such as OAuth app client credentials. Saving replaces the stored value."
            : "Secrets are write-only and belong to this profile. Saving replaces the stored credential."
        }
      />

      <form onSubmit={handleSubmit} className="space-y-4">
        <Field>
          <FieldLabel htmlFor="secret-key">Key name</FieldLabel>
          <Input
            id="secret-key"
            placeholder="LINEAR_API_KEY"
            value={rawKey}
            onChange={(event) => setRawKey(event.target.value)}
            disabled={mode.kind === "edit"}
            required
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="secret-value">Value</FieldLabel>
          <Input
            id="secret-value"
            type="password"
            placeholder={mode.kind === "edit" ? "Enter new secret value" : "Paste secret value"}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            required
          />
        </Field>

        {scope.kind === "profile" && (
          <Field>
            <FieldLabel htmlFor="secret-binding-kind">Binding</FieldLabel>
            <NativeSelect
              id="secret-binding-kind"
              className="w-full"
              value={bindingKind}
              onChange={(event) => {
                const next = event.target.value;

                if (next === "daemon" || next === "proxy") {
                  setBindingKind(next);
                  setValidationError(null);
                }
              }}
            >
              <NativeSelectOption value="proxy">Proxy (domain-pinned HTTP)</NativeSelectOption>
              <NativeSelectOption value="daemon">Daemon-only (webhook signing)</NativeSelectOption>
            </NativeSelect>
          </Field>
        )}

        {bindingKind === "proxy" && (
          <>
            <Field>
              <FieldLabel htmlFor="secret-domains">Pinned hostnames</FieldLabel>
              <Input
                id="secret-domains"
                placeholder="api.linear.app"
                value={domainsText}
                onChange={(event) => setDomainsText(event.target.value)}
                required
              />
              <FieldDescription>
                Comma-separated hostnames the secret proxy may send this secret to.
              </FieldDescription>
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="secret-inject-kind">Injection</FieldLabel>
                <NativeSelect
                  id="secret-inject-kind"
                  className="w-full"
                  value={injectKind}
                  onChange={(event) => {
                    const next = event.target.value;

                    if (next === "bearer" || next === "header" || next === "query") {
                      setInjectKind(next);
                    }
                  }}
                >
                  <NativeSelectOption value="bearer">Bearer token</NativeSelectOption>
                  <NativeSelectOption value="header">Header</NativeSelectOption>
                  <NativeSelectOption value="query">Query parameter</NativeSelectOption>
                </NativeSelect>
              </Field>

              {injectKind !== "bearer" && (
                <Field>
                  <FieldLabel htmlFor="secret-inject-name">
                    {injectKind === "header" ? "Header name" : "Query param"}
                  </FieldLabel>
                  <Input
                    id="secret-inject-name"
                    placeholder={injectKind === "header" ? "Authorization" : "api_key"}
                    value={injectName}
                    onChange={(event) => setInjectName(event.target.value)}
                    required
                  />
                </Field>
              )}
            </div>
          </>
        )}

        {validationError !== null && <FieldError>{validationError}</FieldError>}
        {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving…" : "Save secret"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function SecretsGroup({
  scope,
  title,
  onAdd,
  onEdit,
}: {
  scope: SecretScope;
  title: string;
  onAdd: () => void;
  onEdit: (entry: SecretListEntry) => void;
}) {
  const queryClient = useQueryClient();
  const secretsQuery = useQuery(secretListQueryOptions(scope));

  const deleteMutation = useMutation({
    mutationFn: (key: SecretListEntry["key"]) => deleteSecret(scope, key),
    onSuccess: () => {
      invalidateSecretQueries(queryClient, scope);
    },
  });

  const secrets = (secretsQuery.data?.secrets ?? []).filter(
    (entry) => entry.binding.kind !== "llm",
  );

  let content =
    secrets.length === 0 ? (
      <div className="px-4 py-4 text-xs text-muted-foreground">No secrets stored yet</div>
    ) : (
      <>
        {secrets.map((entry) => (
          <SettingRow
            key={entry.key}
            title={entry.key}
            description={describeSecretBinding(entry.binding)}
            control={
              <div className="flex items-center gap-2">
                <Badge variant="attribute">{entry.binding.kind}</Badge>
                <Button variant="ghost" size="xs" onClick={() => onEdit(entry)}>
                  Edit
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Delete ${entry.key}`}
                        disabled={deleteMutation.isPending}
                      />
                    }
                  >
                    <Trash2Icon className="size-3.5 text-muted-foreground" />
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete {entry.key}?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Modules or webhooks that reference <code>{entry.key}</code> will fail until
                        a replacement secret is stored.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => deleteMutation.mutate(entry.key)}
                        disabled={deleteMutation.isPending}
                      >
                        Delete secret
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            }
          />
        ))}
      </>
    );

  if (secretsQuery.isPending) {
    content = (
      <div className="flex justify-center p-6">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  } else if (secretsQuery.error !== null) {
    content = (
      <div className="px-4 py-4 text-xs text-destructive">{secretsQuery.error.message}</div>
    );
  }

  return (
    <>
      <SettingGroup
        title={title}
        action={
          <Button size="sm" onClick={onAdd}>
            <PlusIcon data-icon="inline-start" />
            <span>Add secret</span>
          </Button>
        }
      >
        {content}
      </SettingGroup>
      {deleteMutation.error !== null && <FieldError>{deleteMutation.error.message}</FieldError>}
    </>
  );
}

function uniqueProviderPresets(presets: readonly OAuthPresetSummary[]): OAuthPresetSummary[] {
  const seen = new Set<OAuthPresetSummary["provider"]>();

  return presets.filter((preset) => {
    if (seen.has(preset.provider)) {
      return false;
    }

    seen.add(preset.provider);

    return true;
  });
}

type VmSecretsView =
  | { kind: "secret"; mode: SecretViewMode }
  | { kind: "oauth-app"; preset: OAuthPresetSummary };

const VM_SCOPE: SecretScope = { kind: "vm" };

export function SecretsSection() {
  const [view, setView] = useState<VmSecretsView | null>(null);
  const presetsQuery = useQuery(oauthPresetsQueryOptions);

  if (view?.kind === "secret") {
    return (
      <SecretFormView
        key={view.mode.kind === "edit" ? view.mode.entry.key : "create"}
        scope={VM_SCOPE}
        mode={view.mode}
        onClose={() => setView(null)}
      />
    );
  }

  if (view?.kind === "oauth-app") {
    const label = OAUTH_PROVIDER_LABELS[view.preset.provider];

    return (
      <div className="space-y-6">
        <SectionHeader
          onBack={() => setView(null)}
          title={`${label} OAuth app credentials`}
          description="Register the OAuth app once for the VM. Each profile then connects its own account."
        />
        <OAuthPresetCredentialsForm preset={view.preset} onSaved={() => setView(null)} />
      </div>
    );
  }

  const providerPresets = uniqueProviderPresets(presetsQuery.data?.presets ?? []);

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Secrets"
        description="VM-wide keys held by the daemon. Integration secrets and account connections live in each profile's settings, and LLM keys under Models & Providers."
      />

      <SettingGroup title="OAuth apps">
        {presetsQuery.error !== null ? (
          <div className="px-4 py-4 text-xs text-destructive">{presetsQuery.error.message}</div>
        ) : (
          providerPresets.map((preset) => (
            <SettingRow
              key={preset.provider}
              title={OAUTH_PROVIDER_LABELS[preset.provider]}
              description={`${preset.clientIdSecretKey}, ${preset.clientSecretSecretKey}`}
              control={
                <div className="flex items-center gap-2">
                  {preset.hasClientCredentials && <StatusBadge status="success">Saved</StatusBadge>}
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => setView({ kind: "oauth-app", preset })}
                  >
                    <KeyRoundIcon data-icon="inline-start" />
                    <span>{preset.hasClientCredentials ? "Replace" : "Set credentials"}</span>
                  </Button>
                </div>
              }
            />
          ))
        )}
      </SettingGroup>

      <SecretsGroup
        scope={VM_SCOPE}
        title="Stored keys"
        onAdd={() => setView({ kind: "secret", mode: { kind: "create" } })}
        onEdit={(entry) => setView({ kind: "secret", mode: { kind: "edit", entry } })}
      />
    </div>
  );
}
