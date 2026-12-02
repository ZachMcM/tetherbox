import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  integrationPagePath,
  type IntegrationConfig,
  type IntegrationRef,
  type InstalledIntegration,
  type RemoveIntegrationArgs,
  type RequestSetupArgs,
} from "@tetherbox/core/app";
import { BlocksIcon, GlobeIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemMedia,
  ItemTitle,
} from "@tetherbox/ui/components/item";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { integrationsQueryOptions, startersQueryOptions } from "../lib/queries.ts";
import type { ChatCardState } from "../lib/transcript.ts";
import { BrowserSignInPanel } from "./browser-sign-in/browser-sign-in-panel.tsx";
import { useOpenSignIn } from "./browser-sign-in/open-sign-ins.ts";
import {
  findInstalled,
  installedName,
  InstalledIcon,
  integrationParams,
  useIntegrationSetupState,
} from "./integrations/installed-integration.tsx";
import { IntegrationSetupPanel } from "./integrations/integration-setup.tsx";
import { useRemoveIntegration } from "./integrations/use-remove-integration.ts";
import { useCliInstallRunner } from "./cli-setup/use-cli-install-runner.ts";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

function RequestCard({
  icon,
  title,
  reason,
  action,
  children,
}: {
  icon: ReactNode;
  title: ReactNode;
  reason: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Item variant="outline">
      <ItemMedia>
        <LogoTile>{icon}</LogoTile>
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none wrap-anywhere">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">{title}</span>
        </ItemTitle>
        <ItemDescription className="line-clamp-none wrap-break-word">{reason}</ItemDescription>
      </ItemContent>
      {action !== undefined && <ItemActions>{action}</ItemActions>}
      {children !== undefined && <ItemFooter className="block">{children}</ItemFooter>}
    </Item>
  );
}

function useIntegrationCardTarget(ref: IntegrationRef) {
  const query = useQuery(integrationsQueryOptions);
  const startersQuery = useQuery(startersQueryOptions);
  const starters = startersQuery.data?.starters ?? [];
  const entry = findInstalled(query.data?.integrations ?? [], ref);
  const { kind, id } = integrationParams(ref);
  const starter = starters.find((item) => item.kind === kind && item.id === id);
  const displayName =
    entry === undefined
      ? starter?.name
      : installedName(
          entry,
          starters.filter((item) => item.kind === "mcp"),
        );

  const isNameLoading = query.isPending || (kind === "mcp" && startersQuery.isPending);

  return { query, entry, isNameLoading, name: displayName ?? id };
}

export interface SetupCardReadiness {
  ready: boolean;
  transitioned: boolean;
  blocked?: boolean;
  name: string;
}

export interface SetupTurnAutoContinue {
  report: (toolCallId: string, state: SetupCardReadiness) => void;
  continueSetup: (fallbackName: string) => void;
  autoSubmitFailed: boolean;
  autoSubmitting: boolean;
  hasBlockedCard: boolean;
}

export function useSetupTurnAutoContinue({
  turnId,
  toolCallIds,
  reply,
}: {
  turnId: string;
  toolCallIds: readonly string[];
  reply: ChatCardState;
}): SetupTurnAutoContinue {
  const [states, setStates] = useState<Record<string, SetupCardReadiness>>({});
  const [autoSubmitting, setAutoSubmitting] = useState(false);
  const [autoSubmitFailed, setAutoSubmitFailed] = useState(false);
  const submittedRef = useRef(false);
  const { nextUserMessage, disabled, onSubmit } = reply;
  const dedupeKey = `setup:${turnId}`;
  const idsKey = toolCallIds.join(",");

  useEffect(() => {
    submittedRef.current = false;
    setAutoSubmitting(false);
    setAutoSubmitFailed(false);
  }, [turnId, idsKey]);

  const report = useCallback((toolCallId: string, next: SetupCardReadiness) => {
    setStates((previous) => {
      const current = previous[toolCallId];

      if (
        current?.ready === next.ready &&
        current.transitioned === next.transitioned &&
        current.blocked === next.blocked &&
        current.name === next.name
      ) {
        return previous;
      }

      return { ...previous, [toolCallId]: next };
    });
  }, []);

  const continueSetup = useCallback(
    (fallbackName: string) => {
      const names = toolCallIds.flatMap((id) => {
        const entry = states[id];

        return entry?.ready ? [entry.name] : [];
      });
      const label = names.length > 0 ? names.join(", ") : fallbackName;

      void onSubmit(`Set up ${label}.`, { dedupeKey }).catch(() => undefined);
    },
    [dedupeKey, onSubmit, states, toolCallIds],
  );

  useEffect(() => {
    if (
      toolCallIds.length === 0 ||
      submittedRef.current ||
      autoSubmitFailed ||
      nextUserMessage !== undefined ||
      disabled
    ) {
      return;
    }

    const reported = toolCallIds.map((id) => states[id]);

    if (reported.some((entry) => entry === undefined || !entry.ready)) {
      return;
    }

    if (!reported.some((entry) => entry?.transitioned === true)) {
      return;
    }

    submittedRef.current = true;
    setAutoSubmitting(true);

    const names = reported.flatMap((entry) => (entry === undefined ? [] : [entry.name]));

    void onSubmit(`Set up ${names.join(", ")}.`, { dedupeKey })
      .catch(() => {
        setAutoSubmitFailed(true);
      })
      .finally(() => {
        setAutoSubmitting(false);
      });
  }, [autoSubmitFailed, dedupeKey, disabled, nextUserMessage, onSubmit, states, toolCallIds]);

  const hasBlockedCard = toolCallIds.some((id) => states[id]?.blocked === true);

  return { report, continueSetup, autoSubmitFailed, autoSubmitting, hasBlockedCard };
}

function InstalledSetupCard({
  toolCallId,
  entry,
  config,
  name,
  href,
  reason,
  reply,
  autoContinue,
}: {
  toolCallId: string;
  entry: InstalledIntegration;
  config: IntegrationConfig;
  name: string;
  href: string;
  reason: string;
  reply: ChatCardState;
  autoContinue: SetupTurnAutoContinue;
}) {
  const setup = useIntegrationSetupState(entry, config);
  const runner = useCliInstallRunner();
  const isLoaded =
    setup.kind === "mcp"
      ? setup.connection.loaded
      : setup.error === null && setup.readiness.isStatusLoaded;
  const ready = setup.kind === "mcp" ? setup.connection.connected : isLoaded && !setup.needsSetup;
  const sawNotReadyRef = useRef(false);
  const [transitioned, setTransitioned] = useState(false);
  const { report } = autoContinue;

  useEffect(() => {
    if (!isLoaded) {
      return;
    }

    if (!ready) {
      sawNotReadyRef.current = true;
      setTransitioned(false);
      report(toolCallId, { ready: false, transitioned: false, name });

      return;
    }

    const didTransition = sawNotReadyRef.current;

    setTransitioned(didTransition);
    report(toolCallId, { ready: true, transitioned: didTransition, name });
  }, [isLoaded, name, ready, report, toolCallId]);

  const showFallbackContinue =
    ready &&
    reply.nextUserMessage === undefined &&
    (!transitioned || autoContinue.autoSubmitFailed || autoContinue.hasBlockedCard);

  return (
    <RequestCard
      icon={<InstalledIcon entry={entry} />}
      title={
        <>
          <span>Set up {name}</span>
          {ready && <StatusBadge status="success">Ready</StatusBadge>}
        </>
      }
      reason={reason}
      action={
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          render={<Link to={href} href={href} />}
        >
          Open page
        </Button>
      }
    >
      {!ready ? (
        <IntegrationSetupPanel setup={setup} config={config} installRunner={runner} />
      ) : autoContinue.autoSubmitting ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          <span>Continuing…</span>
        </div>
      ) : showFallbackContinue ? (
        <Button
          size="sm"
          disabled={reply.disabled}
          onClick={() => autoContinue.continueSetup(name)}
        >
          Continue
        </Button>
      ) : undefined}
    </RequestCard>
  );
}

function IntegrationSetupCard({
  toolCallId,
  ref,
  reason,
  reply,
  autoContinue,
}: {
  toolCallId: string;
  ref: IntegrationRef;
  reason: string;
  reply: ChatCardState;
  autoContinue: SetupTurnAutoContinue;
}) {
  const { query, entry, name } = useIntegrationCardTarget(ref);
  const { report } = autoContinue;
  const uninstalled = !query.isPending && query.error === null && entry === undefined;

  useEffect(() => {
    if (uninstalled) {
      report(toolCallId, { ready: false, transitioned: false, blocked: true, name });
    }
  }, [name, report, toolCallId, uninstalled]);

  if (entry !== undefined && query.data !== undefined) {
    return (
      <InstalledSetupCard
        toolCallId={toolCallId}
        entry={entry}
        config={query.data.config}
        name={name}
        href={integrationPagePath(ref)}
        reason={reason}
        reply={reply}
        autoContinue={autoContinue}
      />
    );
  }

  return (
    <RequestCard icon={<BlocksIcon />} title={`Set up ${name}`} reason={reason}>
      {query.isPending ? (
        <Spinner />
      ) : query.error !== null ? (
        <FieldError>{query.error.message}</FieldError>
      ) : (
        <p className="text-xs text-muted-foreground">{name} isn't installed.</p>
      )}
    </RequestCard>
  );
}

function BrowserLoginCard({
  url,
  reason,
  reply,
}: {
  url: string;
  reason: string;
  reply: ChatCardState;
}) {
  const signInOpen = useOpenSignIn(url) !== undefined;
  const [requested, setRequested] = useState(false);
  const host = new URL(url).host;
  const resolved = reply.nextUserMessage !== undefined;
  const expanded = requested || signInOpen;

  return (
    <RequestCard
      icon={<GlobeIcon />}
      title={`Sign in at ${host}`}
      reason={reason}
      action={
        resolved || expanded ? undefined : (
          <Button size="sm" onClick={() => setRequested(true)}>
            Open browser
          </Button>
        )
      }
    >
      {expanded && !resolved ? (
        <BrowserSignInPanel
          url={url}
          onClose={() => setRequested(false)}
          onSignedIn={() => reply.onSubmit(`Signed in to ${host}.`)}
          disabled={reply.disabled}
        />
      ) : undefined}
    </RequestCard>
  );
}

export function SetupRequestCard({
  toolCallId,
  args: { target, reason },
  reply,
  autoContinue,
}: {
  toolCallId: string;
  args: RequestSetupArgs;
  reply: ChatCardState;
  autoContinue: SetupTurnAutoContinue;
}) {
  switch (target.kind) {
    case "integration":
      return (
        <IntegrationSetupCard
          toolCallId={toolCallId}
          ref={target.ref}
          reason={reason}
          reply={reply}
          autoContinue={autoContinue}
        />
      );
    case "browser-login":
      return <BrowserLoginCard url={target.url} reason={reason} reply={reply} />;
    default: {
      const exhaustive: never = target;

      return exhaustive;
    }
  }
}

export function RemoveIntegrationCard({
  args: { ref, reason },
  reply,
}: {
  args: RemoveIntegrationArgs;
  reply: ChatCardState;
}) {
  const { entry, isNameLoading, name } = useIntegrationCardTarget(ref);
  const removal = useRemoveIntegration(ref);
  const [removedMessage, setRemovedMessage] = useState<string>();
  const { nextUserMessage } = reply;

  if (removedMessage !== undefined || nextUserMessage !== undefined) {
    const reportedRemoval =
      nextUserMessage === `Removed ${name}.` ||
      (entry === undefined && /^Removed .+\.$/s.test(nextUserMessage ?? ""));

    return (
      <Item variant="outline">
        <ItemContent>
          {isNameLoading && removedMessage === undefined ? (
            <Spinner />
          ) : (
            <ItemDescription>
              {removedMessage ?? (reportedRemoval ? nextUserMessage : `Kept ${name}.`)}
            </ItemDescription>
          )}
        </ItemContent>
      </Item>
    );
  }

  const disabled = reply.disabled || isNameLoading || removal.isPending;
  const remove = async () => {
    await removal.mutateAsync();
    const message = `Removed ${name}.`;

    setRemovedMessage(message);
    await reply.onSubmit(message);
  };

  return (
    <RequestCard
      icon={entry === undefined ? <BlocksIcon /> : <InstalledIcon entry={entry} />}
      title={`Remove ${name}?`}
      reason={
        <>
          {reason}
          <span className="block">Every profile loses it.</span>
        </>
      }
      action={
        <>
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => {
              void reply.onSubmit(`Keep ${name}.`).catch(() => undefined);
            }}
          >
            Keep
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={disabled}
            onClick={() => {
              void remove().catch(() => undefined);
            }}
          >
            {removal.isPending && <Spinner data-icon="inline-start" />}
            Remove
          </Button>
        </>
      }
    >
      {removal.error !== null ? <FieldError>{removal.error.message}</FieldError> : undefined}
    </RequestCard>
  );
}
