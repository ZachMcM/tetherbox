import type { ChannelProvider, ChannelStatus } from "@tetherbox/core/app";
import { MessageCircleIcon, SendIcon, type LucideIcon } from "lucide-react";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { cn } from "@tetherbox/ui/lib/utils";

interface ProviderInfo {
  label: string;
  summary: string;
  Icon: LucideIcon;
  iconClass: string;
}

export const PROVIDER_INFO: Record<ChannelProvider, ProviderInfo> = {
  telegram: {
    label: "Telegram",
    summary: "Free Telegram bot. Works with or without Funnel.",
    Icon: SendIcon,
    iconClass: "text-sky-500",
  },
  sendblue: {
    label: "Sendblue",
    summary: "iMessage and SMS. Free for up to 10 contacts. Needs Funnel.",
    Icon: MessageCircleIcon,
    iconClass: "text-blue-500",
  },
};

export function ChannelIcon({
  provider,
  size = "default",
}: {
  provider: ChannelProvider;
  size?: "sm" | "default";
}) {
  const { Icon, iconClass } = PROVIDER_INFO[provider];

  return (
    <LogoTile size={size}>
      <Icon className={cn(iconClass)} />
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
