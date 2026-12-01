import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { setupLinkPath, type ShowSetupLinkArgs } from "@tetherbox/core/app";
import { BlocksIcon, GlobeIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@tetherbox/ui/components/item";
import { integrationsQueryOptions } from "../lib/queries.ts";
import {
  findInstalled,
  installedName,
  InstalledIcon,
  integrationParams,
} from "./integrations/installed-integration.tsx";
import { useMcpStarters } from "./integrations/mcp-server-info.tsx";

export function SetupLinkCard({ args: { target, reason } }: { args: ShowSetupLinkArgs }) {
  const href = setupLinkPath(target);
  const query = useQuery({ ...integrationsQueryOptions, enabled: target.kind === "integration" });
  const starters = useMcpStarters();
  const entry =
    target.kind === "integration"
      ? findInstalled(query.data?.integrations ?? [], target.ref)
      : undefined;
  const title =
    target.kind === "integration"
      ? `Set up ${entry === undefined ? integrationParams(target.ref).id : installedName(entry, starters)}`
      : `Sign in at ${new URL(target.url).host}`;

  return (
    <Item variant="outline">
      <ItemMedia variant="icon">
        {target.kind === "browser-login" ? (
          <GlobeIcon />
        ) : entry === undefined ? (
          <BlocksIcon />
        ) : (
          <InstalledIcon entry={entry} />
        )}
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="break-all">{title}</ItemTitle>
        <ItemDescription className="line-clamp-none wrap-break-word">{reason}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          size="sm"
          nativeButton={false}
          render={
            <Link
              to={target.kind === "browser-login" ? "/integrations/browser" : href}
              href={href}
            />
          }
        >
          Open
        </Button>
      </ItemActions>
    </Item>
  );
}
