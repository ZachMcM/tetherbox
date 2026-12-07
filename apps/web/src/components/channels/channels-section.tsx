import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  channelProviderSchema,
  type ChannelDetail,
  type ChannelId,
  type ChannelProvider,
} from "@tetherbox/core/app";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { botsQueryOptions, channelsQueryOptions } from "../../lib/queries.ts";
import { CenteredSpinner } from "../centered-spinner.tsx";
import { SectionHeader, SettingGroup } from "../settings/shared.tsx";
import { ChannelIcon, ChannelStatusBadge } from "./channel-display.tsx";
import { ChannelDetailView } from "./channel-detail.tsx";
import { ConnectChannelDialog, ProviderOption } from "./connect-channel-dialog.tsx";

type Connecting = { provider: ChannelProvider | undefined } | null;

export function ChannelsSection() {
  const channelsQuery = useQuery(channelsQueryOptions);
  const [selectedId, setSelectedId] = useState<ChannelId | null>(null);
  const [connecting, setConnecting] = useState<Connecting>(null);
  const channels = channelsQuery.data?.channels ?? [];
  const selected = channels.find((channel) => channel.id === selectedId);

  const dialog = (
    <ConnectChannelDialog
      open={connecting !== null}
      initialProvider={connecting?.provider}
      onOpenChange={(open) => {
        if (!open) {
          setConnecting(null);
        }
      }}
      onConnected={(channel) => {
        setConnecting(null);
        setSelectedId(channel.id);
      }}
    />
  );

  if (selected !== undefined) {
    return (
      <ChannelDetailView
        key={selected.id}
        channel={selected}
        onBack={() => setSelectedId(null)}
        onDeleted={() => setSelectedId(null)}
      />
    );
  }

  let content = (
    <>
      {channels.map((channel) => (
        <ChannelRow key={channel.id} channel={channel} onOpen={() => setSelectedId(channel.id)} />
      ))}
    </>
  );

  if (channelsQuery.isPending) {
    content = <CenteredSpinner />;
  } else if (channelsQuery.error !== null) {
    content = (
      <div className="px-4 py-4 text-xs text-destructive">{channelsQuery.error.message}</div>
    );
  }

  const isEmpty = channelsQuery.isSuccess && channels.length === 0;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Channels"
        description="Text your bots from your phone. Each person you allow gets their own conversation, and the bot's reply is texted back."
      />

      {isEmpty ? (
        <SettingGroup
          title="Connect a channel"
          description="Pick a messaging app. You can connect more than one."
        >
          {channelProviderSchema.options.map((provider) => (
            <ProviderOption
              key={provider}
              provider={provider}
              onSelect={() => setConnecting({ provider })}
            />
          ))}
        </SettingGroup>
      ) : (
        <SettingGroup
          title="Connected channels"
          action={
            <Button size="sm" onClick={() => setConnecting({ provider: undefined })}>
              <PlusIcon data-icon="inline-start" />
              <span>Add channel</span>
            </Button>
          }
        >
          {content}
        </SettingGroup>
      )}

      <p className="text-xs text-muted-foreground">
        Channel conversations are hidden from the sidebar. Filter by type to show them, or open one
        from its channel.
      </p>
      {dialog}
    </div>
  );
}

function ChannelRow({ channel, onOpen }: { channel: ChannelDetail; onOpen: () => void }) {
  const botsQuery = useQuery(botsQueryOptions);
  const botName =
    botsQuery.data?.bots.find((bot) => bot.id === channel.botId)?.name ?? channel.botId;
  const details = [channel.account, `to ${botName}`].filter((part) => part !== null);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      <ChannelIcon provider={channel.provider} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{channel.name}</div>
        <div className="mt-0.5 truncate text-xs text-muted-foreground">{details.join(" · ")}</div>
      </div>
      <ChannelStatusBadge status={channel.status} />
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
