import { useId } from "react";
import type { LlmProvider, StarterSummary } from "@tetherbox/core/app";
import { BookOpenIcon, PlugIcon, ServerIcon, TerminalIcon, type LucideIcon } from "lucide-react";
import { cn } from "@tetherbox/ui/lib/utils";
import { ProviderIcon } from "./provider-icons.tsx";
import { INTEGRATION_ICON_SVGS } from "./integration-icon-svgs.ts";
import { starterGroup, type StarterGroup } from "../lib/integration-readiness.ts";

const PROVIDER_ICON_INTEGRATIONS: Readonly<Record<string, LlmProvider>> = {
  claude: "anthropic",
  opencode: "opencode",
};

const FALLBACK_ICONS: Readonly<Record<StarterGroup, LucideIcon>> = {
  mcp: ServerIcon,
  cli: TerminalIcon,
  module: PlugIcon,
  skill: BookOpenIcon,
};

function scopeSvgIds(body: string, prefix: string): string {
  let scoped = body;

  for (const [, id] of body.matchAll(/\bid="([^"]+)"/g)) {
    if (id !== undefined) {
      scoped = scoped
        .replaceAll(`id="${id}"`, `id="${prefix}-${id}"`)
        .replaceAll(`url(#${id})`, `url(#${prefix}-${id})`)
        .replaceAll(`href="#${id}"`, `href="#${prefix}-${id}"`);
    }
  }

  return scoped;
}

export function IntegrationIcon({
  integration,
  className,
}: {
  integration: StarterSummary;
  className?: string | undefined;
}) {
  const idPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const classes = cn("size-4 shrink-0", className);
  const svg = INTEGRATION_ICON_SVGS[integration.id];

  if (svg !== undefined) {
    return (
      <svg
        viewBox={svg.viewBox}
        aria-hidden="true"
        className={classes}
        dangerouslySetInnerHTML={{ __html: scopeSvgIds(svg.body, idPrefix) }}
      />
    );
  }

  const provider = PROVIDER_ICON_INTEGRATIONS[integration.id];

  if (provider !== undefined) {
    return <ProviderIcon provider={provider} className={classes} />;
  }

  const FallbackIcon = FALLBACK_ICONS[starterGroup(integration)];

  return <FallbackIcon aria-hidden="true" className={cn(classes, "text-muted-foreground")} />;
}
