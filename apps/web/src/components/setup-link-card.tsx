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

function useSetupLinkDisplay(target: ShowSetupLinkArgs["target"]) {
  const query = useQuery({ ...integrationsQueryOptions, enabled: target.kind === "integration" });
  const starters = useMcpStarters();

  switch (target.kind) {
    case "browser-login":
      return { icon: <GlobeIcon />, title: `Sign in at ${new URL(target.url).host}` };
    case "integration": {
      const entry = findInstalled(query.data?.integrations ?? [], target.ref);
      const name =
        entry === undefined ? integrationParams(target.ref).id : installedName(entry, starters);

      return {
        title: `Set up ${name}`,
        icon: entry === undefined ? <BlocksIcon /> : <InstalledIcon entry={entry} />,
      };
    }
    default: {
      const exhaustive: never = target;

      return exhaustive;
    }
  }
}

export function SetupLinkCard({ args: { target, reason } }: { args: ShowSetupLinkArgs }) {
  const href = setupLinkPath(target);
  const { icon, title } = useSetupLinkDisplay(target);

  return (
    <Item variant="outline">
      <ItemMedia variant="icon">{icon}</ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="break-all">{title}</ItemTitle>
        <ItemDescription className="line-clamp-none wrap-break-word">{reason}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button size="sm" nativeButton={false} render={<Link to={href} href={href} />}>
          Open
        </Button>
      </ItemActions>
    </Item>
  );
}
