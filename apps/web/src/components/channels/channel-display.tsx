import type { ChannelProvider, ChannelStatus } from "@tetherbox/core/app";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { cn } from "@tetherbox/ui/lib/utils";

interface ProviderInfo {
  label: string;
  summary: string;
  needsFunnel: boolean;
  iconPath: string;
  iconClass: string;
}

export const PROVIDER_INFO: Record<ChannelProvider, ProviderInfo> = {
  telegram: {
    label: "Telegram",
    summary: "Free Telegram bot. Works with or without Funnel.",
    needsFunnel: false,
    iconPath:
      "M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z",
    iconClass: "text-[#26A5E4]",
  },
  sendblue: {
    label: "Sendblue",
    summary: "iMessage and SMS. Free for up to 10 contacts. Needs Funnel.",
    needsFunnel: true,
    iconPath:
      "M5.285 0A5.273 5.273 0 0 0 0 5.285v13.43A5.273 5.273 0 0 0 5.285 24h13.43A5.273 5.273 0 0 0 24 18.715V5.285A5.273 5.273 0 0 0 18.715 0ZM12 4.154a8.809 7.337 0 0 1 8.809 7.338A8.809 7.337 0 0 1 12 18.828a8.809 7.337 0 0 1-2.492-.303A8.656 7.337 0 0 1 5.93 19.93a9.929 7.337 0 0 0 1.54-2.155 8.809 7.337 0 0 1-4.279-6.283A8.809 7.337 0 0 1 12 4.154",
    iconClass: "text-[#34DA50]",
  },
};

export function ChannelGlyph({
  provider,
  className,
}: {
  provider: ChannelProvider;
  className?: string;
}) {
  const { iconPath, iconClass } = PROVIDER_INFO[provider];

  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn(iconClass, className)}
    >
      <path d={iconPath} />
    </svg>
  );
}

export function ChannelIcon({
  provider,
  size = "default",
  className,
}: {
  provider: ChannelProvider;
  size?: "sm" | "default";
  className?: string;
}) {
  return (
    <LogoTile size={size} className={className}>
      <ChannelGlyph provider={provider} />
    </LogoTile>
  );
}

export function ChannelStatusBadge({ status }: { status: ChannelStatus }) {
  switch (status.kind) {
    case "connected":
      return <StatusBadge status="success">Connected</StatusBadge>;
    case "starting":
      return <StatusBadge status="pending">Connecting</StatusBadge>;
    case "needs_public_url":
      return <StatusBadge status="attention">Needs Funnel</StatusBadge>;
    case "disabled":
      return <StatusBadge status="attention">Paused</StatusBadge>;
    case "error":
      return <StatusBadge status="error">Error</StatusBadge>;
    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
}

export function channelStatusDescription(status: ChannelStatus): string {
  switch (status.kind) {
    case "connected":
      return status.transport === "webhook"
        ? "Receiving messages through the public webhook."
        : "Receiving messages by long polling. No public URL needed.";
    case "starting":
      return "Connecting to the provider.";
    case "needs_public_url":
      return "Turn on public webhooks with `tetherbox funnel on` so the provider can reach this VM.";
    case "disabled":
      return "Paused. Messages are ignored until you turn the channel back on.";
    case "error":
      return status.message;
    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
}

const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export function formatRelative(iso: string, now = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);

  if (Math.abs(minutes) < 60) {
    return relativeTime.format(minutes, "minute");
  }

  const hours = Math.round(minutes / 60);

  return Math.abs(hours) < 48
    ? relativeTime.format(hours, "hour")
    : relativeTime.format(Math.round(hours / 24), "day");
}
