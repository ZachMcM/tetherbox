import { useId, type ComponentProps, type ComponentType } from "react";
import type { LlmProvider, StarterSummary } from "@tetherbox/core/app";
import { BookOpenIcon, PlugIcon, TerminalIcon } from "lucide-react";
import { cn } from "@tetherbox/ui/lib/utils";
import { ProviderIcon } from "./provider-icons.tsx";
import { INTEGRATION_ICON_SVGS, type IntegrationIconSvg } from "./integration-icon-svgs.ts";
import { starterGroup, type StarterGroup } from "../lib/integration-readiness.ts";

const PROVIDER_ICON_INTEGRATIONS: Readonly<Record<string, LlmProvider>> = {
  opencode: "opencode",
};

export function McpIcon(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M15.688 2.343a2.588 2.588 0 00-3.61 0l-9.626 9.44a.863.863 0 01-1.203 0 .823.823 0 010-1.18l9.626-9.44a4.313 4.313 0 016.016 0 4.116 4.116 0 011.204 3.54 4.3 4.3 0 013.609 1.18l.05.05a4.115 4.115 0 010 5.9l-8.706 8.537a.274.274 0 000 .393l1.788 1.754a.823.823 0 010 1.18.863.863 0 01-1.203 0l-1.788-1.753a1.92 1.92 0 010-2.754l8.706-8.538a2.47 2.47 0 000-3.54l-.05-.049a2.588 2.588 0 00-3.607-.003l-7.172 7.034-.002.002-.098.097a.863.863 0 01-1.204 0 .823.823 0 010-1.18l7.273-7.133a2.47 2.47 0 00-.003-3.537z" />
      <path d="M14.485 4.703a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a4.115 4.115 0 000 5.9 4.314 4.314 0 006.016 0l7.12-6.982a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a2.588 2.588 0 01-3.61 0 2.47 2.47 0 010-3.54l7.12-6.982z" />
    </svg>
  );
}

const FALLBACK_ICONS: Readonly<Record<StarterGroup, ComponentType<ComponentProps<"svg">>>> = {
  mcp: McpIcon,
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

export function BrandSvg({ svg, className }: { svg: IntegrationIconSvg; className?: string }) {
  const idPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  return (
    <svg
      viewBox={svg.viewBox}
      aria-hidden="true"
      className={className}
      dangerouslySetInnerHTML={{ __html: scopeSvgIds(svg.body, idPrefix) }}
    />
  );
}

export function IntegrationIcon({
  integration,
  className,
}: {
  integration: StarterSummary;
  className?: string | undefined;
}) {
  const classes = cn("size-4 shrink-0", className);
  const svg = INTEGRATION_ICON_SVGS[integration.id];

  if (svg !== undefined) {
    return <BrandSvg svg={svg} className={classes} />;
  }

  const provider = PROVIDER_ICON_INTEGRATIONS[integration.id];

  if (provider !== undefined) {
    return <ProviderIcon provider={provider} className={classes} />;
  }

  const FallbackIcon = FALLBACK_ICONS[starterGroup(integration)];

  return <FallbackIcon aria-hidden="true" className={cn(classes, "text-muted-foreground")} />;
}
