import { useState, type ReactNode } from "react";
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

function InstalledSetupCard({
  entry,
  config,
  name,
  href,
  reason,
  reply,
}: {
  entry: InstalledIntegration;
  config: IntegrationConfig;
  name: string;
  href: string;
  reason: string;
  reply: ChatCardState;
}) {
  const setup = useIntegrationSetupState(entry, config);
  const runner = useCliInstallRunner();
  const ready =
    setup.kind === "mcp"
      ? setup.connection.connected
      : setup.error === null && setup.readiness.isStatusLoaded && !setup.needsSetup;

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
      ) : reply.nextUserMessage === undefined ? (
        <Button
          size="sm"
          disabled={reply.disabled}
          onClick={() => {
            void reply.onSubmit(`Set up ${name}.`).catch(() => undefined);
          }}
        >
          Done
        </Button>
      ) : undefined}
    </RequestCard>
  );
}

function IntegrationSetupCard({
  ref,
  reason,
  reply,
}: {
  ref: IntegrationRef;
  reason: string;
  reply: ChatCardState;
}) {
  const { query, entry, name } = useIntegrationCardTarget(ref);

  if (entry !== undefined && query.data !== undefined) {
    return (
      <InstalledSetupCard
        entry={entry}
        config={query.data.config}
        name={name}
        href={integrationPagePath(ref)}
        reason={reason}
        reply={reply}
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
  args: { target, reason },
  reply,
}: {
  args: RequestSetupArgs;
  reply: ChatCardState;
}) {
  switch (target.kind) {
    case "integration":
      return <IntegrationSetupCard ref={target.ref} reason={reason} reply={reply} />;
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
