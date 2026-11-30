import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  requestAuthArgsSchema,
  type AuthRequest,
  type ProfileId,
  type RequestAuthArgs,
  type SecretBinding,
  type SecretInjection,
} from "@tetherbox/core/app";
import { KeyRoundIcon } from "lucide-react";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import {
  cliStatusQueryOptions,
  oauthPresetsQueryOptions,
  profileOAuthLoginsQueryOptions,
  secretListQueryOptions,
  profileDetailQueryOptions,
} from "../lib/queries.ts";
import { OAuthPresetInlineCard } from "./auth-setup/inline-cards.tsx";
import { BrowserSignInPanel } from "./browser-sign-in/browser-sign-in-panel.tsx";
import { SameAccountShortcut } from "./auth-setup/same-account-shortcut.tsx";
import { SecretValueForm } from "./auth-setup/secret-value-form.tsx";
import { describeSecretBinding, findPresetLogin } from "../lib/auth-status.ts";
import { CliAuthFlowPanel } from "./cli-setup/cli-auth-flow-panel.tsx";
import { useCliInstallRunner } from "./cli-setup/use-cli-install-runner.ts";
import { McpConnectForm, useMcpConnection } from "./auth-setup/mcp-connect-form.tsx";

type ValueRequest = Extract<AuthRequest, { kind: "value" }>;
type OAuthRequest = Extract<AuthRequest, { kind: "oauth" }>;
type CliLoginRequest = Extract<AuthRequest, { kind: "cli-login" }>;
type BrowserLoginRequest = Extract<AuthRequest, { kind: "browser-login" }>;
type McpRequest = Extract<AuthRequest, { kind: "mcp" }>;
export type AuthCompletionHandler = (message: string) => void;

function injectionMatches(stored: SecretInjection, wanted: SecretInjection): boolean {
  switch (wanted.kind) {
    case "bearer":
      return stored.kind === "bearer";
    case "header":
      return stored.kind === "header" && stored.name.toLowerCase() === wanted.name.toLowerCase();
    case "query":
      return stored.kind === "query" && stored.name === wanted.name;
    default: {
      const exhaustive: never = wanted;

      return exhaustive;
    }
  }
}

function bindingMatches(stored: SecretBinding, wanted: ValueRequest["binding"]): boolean {
  if (wanted.kind === "daemon" || stored.kind !== "proxy") {
    return stored.kind === wanted.kind;
  }

  return (
    wanted.domains.every((domain) => stored.domains.includes(domain)) &&
    injectionMatches(stored.inject, wanted.inject)
  );
}

function bindingToSave(
  stored: SecretBinding | undefined,
  wanted: ValueRequest["binding"],
): ValueRequest["binding"] {
  if (
    wanted.kind !== "proxy" ||
    stored?.kind !== "proxy" ||
    !injectionMatches(stored.inject, wanted.inject)
  ) {
    return wanted;
  }

  const kept = stored.domains.filter((domain) => !wanted.domains.includes(domain));

  return { ...wanted, domains: [...wanted.domains, ...kept] };
}

export function parseRequestAuthArgs(args: unknown): RequestAuthArgs | undefined {
  const parsed = requestAuthArgsSchema.safeParse(args);

  return parsed.success ? parsed.data : undefined;
}

function useNotifyWhenCompleted(
  done: boolean | undefined,
  message: string,
  onComplete: AuthCompletionHandler,
): void {
  const startedIncomplete = useRef<boolean | undefined>(undefined);
  const notified = useRef(false);

  useEffect(() => {
    if (done === undefined) {
      return;
    }

    if (startedIncomplete.current === undefined) {
      startedIncomplete.current = !done;

      return;
    }

    if (done && startedIncomplete.current && !notified.current) {
      notified.current = true;
      onComplete(message);
    }
  }, [done, message, onComplete]);
}

function RequestStatusBadge({ done }: { done: boolean | undefined }) {
  if (done === undefined) {
    return <StatusBadge status="pending">Checking…</StatusBadge>;
  }

  return done ? (
    <StatusBadge status="success">Done</StatusBadge>
  ) : (
    <StatusBadge status="attention">Needs setup</StatusBadge>
  );
}

function CardShell({
  title,
  reason,
  done,
  children,
}: {
  title: ReactNode;
  reason: string;
  done: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <KeyRoundIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="text-sm font-semibold">{title}</div>
            <p className="mt-0.5 text-xs text-muted-foreground">{reason}</p>
          </div>
        </div>
        <RequestStatusBadge done={done} />
      </div>
      {done === false && children}
    </div>
  );
}

function SecretValueCard({
  request,
  reason,
  profileId,
  onComplete,
}: {
  request: ValueRequest;
  reason: string;
  profileId: ProfileId;
  onComplete: AuthCompletionHandler;
}) {
  const secretsQuery = useQuery(secretListQueryOptions({ kind: "profile", profileId }));
  const stored = secretsQuery.data?.secrets.find((entry) => entry.key === request.key);
  const done =
    secretsQuery.data === undefined
      ? undefined
      : stored !== undefined && bindingMatches(stored.binding, request.binding);

  const binding = bindingToSave(stored?.binding, request.binding);

  useNotifyWhenCompleted(done, `Saved ${request.key}.`, onComplete);

  return (
    <CardShell
      title={<span className="font-mono text-xs">{request.key}</span>}
      reason={reason}
      done={done}
    >
      <SameAccountShortcut
        profileId={profileId}
        credential={{ kind: "secret", key: request.key }}
      />
      <SecretValueForm profileId={profileId} secretKey={request.key} binding={binding}>
        <p className="text-xs text-muted-foreground">{describeSecretBinding(binding)}</p>
      </SecretValueForm>
    </CardShell>
  );
}

function OAuthCard({
  request,
  reason,
  profileId,
  onComplete,
}: {
  request: OAuthRequest;
  reason: string;
  profileId: ProfileId;
  onComplete: AuthCompletionHandler;
}) {
  const presetsQuery = useQuery({ ...oauthPresetsQueryOptions, refetchOnWindowFocus: "always" });
  const loginsQuery = useQuery({
    ...profileOAuthLoginsQueryOptions(profileId),
    refetchOnWindowFocus: "always",
  });
  const preset = presetsQuery.data?.presets.find((entry) => entry.id === request.preset);
  const login =
    loginsQuery.data !== undefined
      ? findPresetLogin(loginsQuery.data.logins, request.preset)
      : undefined;
  const done = loginsQuery.data === undefined ? undefined : login !== undefined;
  const label = preset?.label ?? request.preset;

  useNotifyWhenCompleted(done, `Connected ${label}.`, onComplete);

  return (
    <CardShell title={`Connect ${label}`} reason={reason} done={done}>
      {preset !== undefined ? (
        <OAuthPresetInlineCard
          profileId={profileId}
          preset={preset}
          activeLogin={login}
          showStatusBadge={false}
        />
      ) : (
        <p className="text-xs text-muted-foreground">Unknown OAuth preset {request.preset}.</p>
      )}
    </CardShell>
  );
}

function McpLoginCard({
  request,
  reason,
  profileId,
  onComplete,
}: {
  request: McpRequest;
  reason: string;
  profileId: ProfileId;
  onComplete: AuthCompletionHandler;
}) {
  const profileQuery = useQuery(profileDetailQueryOptions(profileId));
  const server = profileQuery.data?.profile.mcpServers.find(
    (entry) => entry.name === request.server,
  )?.server;
  const { loaded, connected } = useMcpConnection(profileId, request.server, server);
  const done = server !== undefined && loaded ? connected : undefined;

  useNotifyWhenCompleted(done, `Connected ${request.server}.`, onComplete);

  return (
    <CardShell title={`Connect ${request.server}`} reason={reason} done={done}>
      {server !== undefined ? (
        <McpConnectForm profileId={profileId} name={request.server} server={server} />
      ) : (
        <p className="text-xs text-muted-foreground">
          {profileQuery.data === undefined
            ? "Loading…"
            : `This profile has no MCP server named ${request.server} yet.`}
        </p>
      )}
    </CardShell>
  );
}

function CliLoginCard({
  request,
  reason,
  profileId,
  onComplete,
}: {
  request: CliLoginRequest;
  reason: string;
  profileId: ProfileId;
  onComplete: AuthCompletionHandler;
}) {
  const cliQuery = useQuery({
    ...cliStatusQueryOptions(profileId),
    refetchOnWindowFocus: "always",
  });
  const installRunner = useCliInstallRunner();
  const entry = cliQuery.data?.clis.find((cli) => cli.integrationId === request.integration);
  const done =
    cliQuery.data === undefined
      ? undefined
      : entry?.status.kind === "installed" &&
        (entry.status.auth === "authenticated" || entry.status.auth === "none");
  const label = entry?.name ?? request.integration;
  const installOnly = entry?.hasAuth === false;

  useNotifyWhenCompleted(
    done,
    installOnly ? `Installed ${label}.` : `Signed in to ${label}.`,
    onComplete,
  );

  return (
    <CardShell
      title={installOnly ? `Install ${label}` : `Sign in to ${label}`}
      reason={reason}
      done={done}
    >
      {entry !== undefined ? (
        <CliAuthFlowPanel
          profileId={profileId}
          entry={entry}
          installRunner={installRunner}
          showStatusBadge={false}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          No integration named {request.integration} has a CLI.
        </p>
      )}
    </CardShell>
  );
}

/**
 * The daemon cannot tell whether a site is signed in, so the card is done once the user says so
 * or has replied since.
 */
function BrowserLoginCard({
  request,
  reason,
  profileId,
  answered,
  onComplete,
}: {
  request: BrowserLoginRequest;
  reason: string;
  profileId: ProfileId;
  answered: boolean;
  onComplete: AuthCompletionHandler;
}) {
  const [signedIn, setSignedIn] = useState(false);
  const site = new URL(request.url).host;

  return (
    <CardShell title={`Sign in to ${site}`} reason={reason} done={signedIn || answered}>
      <BrowserSignInPanel
        profileId={profileId}
        url={request.url}
        onSignedIn={() => {
          setSignedIn(true);
          onComplete(`Signed in to ${site}.`);
        }}
      />
    </CardShell>
  );
}

export function AuthRequestCard({
  args,
  profileId,
  answered,
  onComplete,
}: {
  args: RequestAuthArgs;
  profileId: ProfileId;
  /** Whether the user has sent a message since this request. */
  answered: boolean;
  onComplete: AuthCompletionHandler;
}) {
  const { request, reason } = args;

  switch (request.kind) {
    case "value":
      return (
        <SecretValueCard
          request={request}
          reason={reason}
          profileId={profileId}
          onComplete={onComplete}
        />
      );
    case "oauth":
      return (
        <OAuthCard
          request={request}
          reason={reason}
          profileId={profileId}
          onComplete={onComplete}
        />
      );
    case "mcp":
      return (
        <McpLoginCard
          request={request}
          reason={reason}
          profileId={profileId}
          onComplete={onComplete}
        />
      );
    case "cli-login":
      return (
        <CliLoginCard
          request={request}
          reason={reason}
          profileId={profileId}
          onComplete={onComplete}
        />
      );
    case "browser-login":
      return (
        <BrowserLoginCard
          request={request}
          reason={reason}
          profileId={profileId}
          answered={answered}
          onComplete={onComplete}
        />
      );
    default: {
      const exhaustive: never = request;

      return exhaustive;
    }
  }
}
