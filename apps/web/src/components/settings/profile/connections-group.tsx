import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  customOAuthLoginSchema,
  secretKeySchema,
  type CustomOAuthLoginInput,
  type OAuthPresetSummary,
} from "@tetherbox/core/app";
import { LinkIcon, PlusIcon } from "lucide-react";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { Button } from "@tetherbox/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { appClient, expectOk, queryKeys, unwrapJson } from "../../../lib/api.ts";
import { openAuthWindow } from "../../../lib/auth-window.ts";
import { parseDomainsList, splitList } from "../../../lib/lists.ts";
import {
  invalidateSecretQueries,
  oauthPresetsQueryOptions,
  profileOAuthLoginsQueryOptions,
  putSecret,
} from "../../../lib/queries.ts";
import { describePresetLogin, findPresetLogin } from "../../../lib/auth-status.ts";
import { AuthorizationPendingAlert } from "../../auth-setup/authorization-pending-alert.tsx";
import { SameAccountShortcut } from "../../auth-setup/same-account-shortcut.tsx";
import {
  OAuthPresetConnectForm,
  OAuthRedirectUriField,
} from "../../auth-setup/oauth-preset-forms.tsx";
import { SectionHeader, SettingGroup, SettingRow } from "../shared.tsx";

export function CustomOAuthView({
  profileId,
  onClose,
}: {
  profileId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [secretKey, setSecretKey] = useState("");
  const [authorizationUrl, setAuthorizationUrl] = useState("");
  const [tokenUrl, setTokenUrl] = useState("");
  const [domainsText, setDomainsText] = useState("");
  const [scopesText, setScopesText] = useState("");
  const [clientIdSecretKey, setClientIdSecretKey] = useState("");
  const [clientIdValue, setClientIdValue] = useState("");
  const [clientSecretSecretKey, setClientSecretSecretKey] = useState("");
  const [clientSecretValue, setClientSecretValue] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [authUrl, setAuthUrl] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async (input: {
      payload: CustomOAuthLoginInput;
      clientIdSecret?: { key: string; value: string };
      clientSecret?: { key: string; value: string };
    }) => {
      for (const entry of [input.clientIdSecret, input.clientSecret]) {
        if (entry !== undefined) {
          await putSecret({ kind: "vm" }, { ...entry, binding: { kind: "daemon" } });
        }
      }

      return unwrapJson(
        await appClient.profiles[":profileId"].oauth.custom.start.$post({
          param: { profileId },
          json: input.payload,
        }),
      );
    },
    onSuccess: (data) => {
      invalidateSecretQueries(queryClient, { kind: "vm" });
      setAuthUrl(data.authorizationUrl);
      openAuthWindow(data.authorizationUrl);
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const parsedSecretKey = secretKeySchema.safeParse(secretKey.trim().toUpperCase());

    if (!parsedSecretKey.success) {
      setValidationError("Enter a valid secret key (for example SPOTIFY_OAUTH).");

      return;
    }

    const effectiveClientIdKeyRaw =
      clientIdSecretKey.trim() !== ""
        ? clientIdSecretKey.trim().toUpperCase()
        : `${parsedSecretKey.data}_CLIENT_ID`;
    const parsedClientIdKey = secretKeySchema.safeParse(effectiveClientIdKeyRaw);

    if (!parsedClientIdKey.success) {
      setValidationError("Enter a valid client ID secret key.");

      return;
    }

    let parsedClientSecretKey: string | undefined;

    if (clientSecretSecretKey.trim() !== "" || clientSecretValue.trim() !== "") {
      const rawKey =
        clientSecretSecretKey.trim() !== ""
          ? clientSecretSecretKey.trim().toUpperCase()
          : `${parsedSecretKey.data}_CLIENT_SECRET`;
      const parsed = secretKeySchema.safeParse(rawKey);

      if (!parsed.success) {
        setValidationError("Enter a valid client secret key.");

        return;
      }

      parsedClientSecretKey = parsed.data;
    }

    const parsedDomains = parseDomainsList(domainsText);

    if (!parsedDomains.ok) {
      setValidationError(parsedDomains.error);

      return;
    }

    const scopes = splitList(scopesText);

    if (scopes.length === 0) {
      setValidationError("Enter at least one OAuth scope.");

      return;
    }

    const parsedPayload = customOAuthLoginSchema.safeParse({
      secretKey: parsedSecretKey.data,
      authorizationUrl: authorizationUrl.trim(),
      tokenUrl: tokenUrl.trim(),
      domains: parsedDomains.domains,
      scopes,
      clientIdSecretKey: parsedClientIdKey.data,
      ...(parsedClientSecretKey !== undefined
        ? { clientSecretSecretKey: parsedClientSecretKey }
        : {}),
    });

    if (!parsedPayload.success) {
      setValidationError(parsedPayload.error.issues[0]?.message ?? "Invalid OAuth settings.");

      return;
    }

    setValidationError(null);
    mutation.mutate({
      payload: parsedPayload.data,
      ...(clientIdValue.trim() !== ""
        ? { clientIdSecret: { key: parsedClientIdKey.data, value: clientIdValue.trim() } }
        : {}),
      ...(parsedClientSecretKey !== undefined && clientSecretValue.trim() !== ""
        ? { clientSecret: { key: parsedClientSecretKey, value: clientSecretValue.trim() } }
        : {}),
    });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        onBack={onClose}
        title="Add custom OAuth2 integration"
        description="Register the redirect URI below with your provider before authorizing. The client ID and secret are stored VM-wide; the token belongs to this profile."
      />

      <form onSubmit={handleSubmit} className="space-y-3">
        <OAuthRedirectUriField />
        <Field>
          <FieldLabel htmlFor="custom-oauth-key">Token secret key</FieldLabel>
          <Input
            id="custom-oauth-key"
            placeholder="SPOTIFY_OAUTH"
            value={secretKey}
            onChange={(event) => setSecretKey(event.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="custom-oauth-auth-url">Authorization URL</FieldLabel>
          <Input
            id="custom-oauth-auth-url"
            placeholder="https://accounts.example.com/authorize"
            value={authorizationUrl}
            onChange={(event) => setAuthorizationUrl(event.target.value)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="custom-oauth-token-url">Token URL</FieldLabel>
          <Input
            id="custom-oauth-token-url"
            placeholder="https://accounts.example.com/token"
            value={tokenUrl}
            onChange={(event) => setTokenUrl(event.target.value)}
            required
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="custom-oauth-domains">Pinned API domains</FieldLabel>
            <Input
              id="custom-oauth-domains"
              placeholder="api.example.com"
              value={domainsText}
              onChange={(event) => setDomainsText(event.target.value)}
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="custom-oauth-scopes">Scopes</FieldLabel>
            <Input
              id="custom-oauth-scopes"
              placeholder="read write"
              value={scopesText}
              onChange={(event) => setScopesText(event.target.value)}
              required
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="custom-oauth-cid-key">Client ID secret key</FieldLabel>
            <Input
              id="custom-oauth-cid-key"
              placeholder="Defaults to <KEY>_CLIENT_ID"
              value={clientIdSecretKey}
              onChange={(event) => setClientIdSecretKey(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="custom-oauth-cid-val">Client ID value (optional)</FieldLabel>
            <Input
              id="custom-oauth-cid-val"
              placeholder="Leave blank if already stored"
              value={clientIdValue}
              onChange={(event) => setClientIdValue(event.target.value)}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field>
            <FieldLabel htmlFor="custom-oauth-csec-key">Client secret key (optional)</FieldLabel>
            <Input
              id="custom-oauth-csec-key"
              placeholder="<KEY>_CLIENT_SECRET"
              value={clientSecretSecretKey}
              onChange={(event) => setClientSecretSecretKey(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="custom-oauth-csec-val">Client secret value (optional)</FieldLabel>
            <Input
              id="custom-oauth-csec-val"
              type="password"
              placeholder="Leave blank if already stored"
              value={clientSecretValue}
              onChange={(event) => setClientSecretValue(event.target.value)}
            />
          </Field>
        </div>
        <FieldDescription>
          Provide values above to store them as VM-wide daemon secrets before redirecting.
        </FieldDescription>

        {authUrl !== null && <AuthorizationPendingAlert url={authUrl} />}

        {validationError !== null && <FieldError>{validationError}</FieldError>}
        {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {authUrl !== null ? "Done" : "Cancel"}
          </Button>
          <Button type="submit" size="sm" disabled={mutation.isPending}>
            {mutation.isPending ? "Starting…" : "Authorize"}
          </Button>
        </div>
      </form>
    </div>
  );
}

export function ConnectPresetView({
  profileId,
  preset,
  onClose,
}: {
  profileId: string;
  preset: OAuthPresetSummary;
  onClose: () => void;
}) {
  return (
    <div className="space-y-6">
      <SectionHeader
        onBack={onClose}
        title={`Connect ${preset.label}`}
        description={`Stores a refreshing token for this profile under ${preset.secretKey}, pinned to ${preset.domains.join(", ")}.`}
      />
      <SameAccountShortcut
        profileId={profileId}
        credential={{ kind: "oauth", key: preset.secretKey }}
        onCopied={onClose}
      />
      <OAuthPresetConnectForm profileId={profileId} preset={preset} />
    </div>
  );
}

export function ConnectionsGroup({
  profileId,
  onConnectPreset,
  onAddCustom,
}: {
  profileId: string;
  onConnectPreset: (preset: OAuthPresetSummary) => void;
  onAddCustom: () => void;
}) {
  const queryClient = useQueryClient();
  const presetsQuery = useQuery(oauthPresetsQueryOptions);
  const loginsQuery = useQuery({
    ...profileOAuthLoginsQueryOptions(profileId),
    refetchOnWindowFocus: "always",
  });

  const logoutMutation = useMutation({
    mutationFn: async (target: string) => {
      await expectOk(
        await appClient.profiles[":profileId"].oauth[":target"].$delete({
          param: { profileId, target },
        }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.profileOAuthLogins(profileId) });
    },
  });

  const error = presetsQuery.error ?? loginsQuery.error;

  if (presetsQuery.data === undefined || loginsQuery.data === undefined) {
    return (
      <SettingGroup title="Connected accounts">
        {error !== null ? (
          <div className="px-4 py-4 text-xs text-destructive">{error.message}</div>
        ) : (
          <div className="flex justify-center p-6">
            <Spinner className="size-4 text-muted-foreground" />
          </div>
        )}
      </SettingGroup>
    );
  }

  const presets = presetsQuery.data.presets;
  const logins = loginsQuery.data.logins;
  const customLogins = logins.filter((entry) => entry.kind === "custom");

  return (
    <>
      <SettingGroup
        title="Connected accounts"
        action={
          <Button size="sm" variant="ghost" onClick={onAddCustom}>
            <PlusIcon data-icon="inline-start" />
            <span>Add custom OAuth2</span>
          </Button>
        }
      >
        {presets.map((preset) => {
          const activeLogin = findPresetLogin(logins, preset.id);

          return (
            <SettingRow
              key={preset.id}
              title={preset.label}
              description={
                preset.hasClientCredentials
                  ? describePresetLogin(preset, activeLogin)
                  : "Set the OAuth app credentials in Settings › Secrets first."
              }
              control={
                <div className="flex items-center gap-2">
                  {activeLogin !== undefined && (
                    <StatusBadge status="success">Connected</StatusBadge>
                  )}
                  <Button
                    variant={activeLogin !== undefined ? "ghost" : "outline"}
                    size="xs"
                    disabled={!preset.hasClientCredentials}
                    onClick={() => onConnectPreset(preset)}
                  >
                    {activeLogin === undefined && <LinkIcon data-icon="inline-start" />}
                    <span>{activeLogin !== undefined ? "Reconnect" : "Connect"}</span>
                  </Button>
                  {activeLogin !== undefined && (
                    <Button
                      variant="destructive-outline"
                      size="xs"
                      disabled={logoutMutation.isPending}
                      onClick={() => logoutMutation.mutate(preset.id)}
                    >
                      Disconnect
                    </Button>
                  )}
                </div>
              }
            />
          );
        })}
        {customLogins.map((entry) => (
          <SettingRow
            key={entry.secretKey}
            title={entry.secretKey}
            description={`${entry.domains.join(", ")} · expires ${entry.expires}`}
            control={
              <Button
                variant="destructive-outline"
                size="xs"
                disabled={logoutMutation.isPending}
                onClick={() => logoutMutation.mutate(entry.secretKey)}
              >
                Disconnect
              </Button>
            }
          />
        ))}
      </SettingGroup>
      {logoutMutation.error !== null && <FieldError>{logoutMutation.error.message}</FieldError>}
    </>
  );
}
