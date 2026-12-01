import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  integrationPagePath,
  type IntegrationRef,
  type ShowSetupLinkArgs,
} from "@tetherbox/core/app";
import { BlocksIcon, GlobeIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemMedia,
  ItemTitle,
} from "@tetherbox/ui/components/item";
import { integrationsQueryOptions } from "../lib/queries.ts";
import { BrowserSignInPanel } from "./browser-sign-in/browser-sign-in-panel.tsx";
import { useOpenSignIn } from "./browser-sign-in/open-sign-ins.ts";
import {
  findInstalled,
  installedName,
  InstalledIcon,
  integrationParams,
} from "./integrations/installed-integration.tsx";
import { useMcpStarters } from "./integrations/mcp-server-info.tsx";

function SetupCard({
  icon,
  title,
  reason,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  reason: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Item variant="outline">
      <ItemMedia variant="icon">{icon}</ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="break-all">{title}</ItemTitle>
        <ItemDescription className="line-clamp-none wrap-break-word">{reason}</ItemDescription>
      </ItemContent>
      {action !== undefined && <ItemActions>{action}</ItemActions>}
      {children !== undefined && <ItemFooter className="block">{children}</ItemFooter>}
    </Item>
  );
}

function IntegrationSetupCard({ target, reason }: { target: IntegrationRef; reason: string }) {
  const query = useQuery(integrationsQueryOptions);
  const starters = useMcpStarters();
  const entry = findInstalled(query.data?.integrations ?? [], target);
  const name = entry === undefined ? integrationParams(target).id : installedName(entry, starters);
  const href = integrationPagePath(target);

  return (
    <SetupCard
      icon={entry === undefined ? <BlocksIcon /> : <InstalledIcon entry={entry} />}
      title={`Set up ${name}`}
      reason={reason}
      action={
        <Button size="sm" nativeButton={false} render={<Link to={href} href={href} />}>
          Open
        </Button>
      }
    />
  );
}

function BrowserLoginCard({ url, reason }: { url: string; reason: string }) {
  const signInOpen = useOpenSignIn(url) !== undefined;
  const [requested, setRequested] = useState(false);
  const expanded = requested || signInOpen;

  return (
    <SetupCard
      icon={<GlobeIcon />}
      title={`Sign in at ${new URL(url).host}`}
      reason={reason}
      action={
        expanded ? undefined : (
          <Button size="sm" onClick={() => setRequested(true)}>
            Open browser
          </Button>
        )
      }
    >
      {expanded ? <BrowserSignInPanel url={url} onClose={() => setRequested(false)} /> : undefined}
    </SetupCard>
  );
}

export function SetupLinkCard({ args: { target, reason } }: { args: ShowSetupLinkArgs }) {
  switch (target.kind) {
    case "integration":
      return <IntegrationSetupCard target={target.ref} reason={reason} />;
    case "browser-login":
      return <BrowserLoginCard url={target.url} reason={reason} />;
    default: {
      const exhaustive: never = target;

      return exhaustive;
    }
  }
}
