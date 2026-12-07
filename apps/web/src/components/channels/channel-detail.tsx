import { useId, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CHANNEL_INBOX_RESET_HOURS,
  type ChannelDetail,
  type ChannelPeer,
  type UpdateChannelInput,
} from "@tetherbox/core/app";
import { CheckIcon, CopyIcon, MessageCircleIcon, Trash2Icon, UserPlusIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@tetherbox/ui/components/alert-dialog";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { FieldError } from "@tetherbox/ui/components/field";
import { Input } from "@tetherbox/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";
import { Switch } from "@tetherbox/ui/components/switch";
import { appClient, expectOk, queryKeys, unwrapJson } from "../../lib/api.ts";
import { botsQueryOptions } from "../../lib/queries.ts";
import { SectionHeader, SettingGroup, SettingRow } from "../settings/shared.tsx";
import {
  ChannelIcon,
  ChannelStatusBadge,
  PROVIDER_INFO,
  channelStatusDescription,
  formatRelative,
} from "./channel-display.tsx";

function resetLabel(hours: number): string {
  return hours < 24 ? `${hours} hours` : hours === 24 ? "1 day" : `${hours / 24} days`;
}

function useUpdateChannel(channel: ChannelDetail) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpdateChannelInput) =>
      unwrapJson(
        await appClient.channels[":channelId"].$patch({
          param: { channelId: channel.id },
          json: input,
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.channels });
    },
  });
}

export function ChannelDetailView({
  channel,
  onBack,
  onDeleted,
}: {
  channel: ChannelDetail;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const update = useUpdateChannel(channel);
  const { label } = PROVIDER_INFO[channel.provider];

  return (
    <div className="space-y-6">
      <SectionHeader
        onBack={onBack}
        title={
          <span className="inline-flex items-center gap-2.5">
            <ChannelIcon provider={channel.provider} />
            <span>{channel.name}</span>
          </span>
        }
        description={[label, channel.account].filter((part) => part !== null).join(" · ")}
      />

      <ConnectionGroup channel={channel} update={update} />
      <RoutingGroup channel={channel} update={update} />
      <SendersGroup channel={channel} update={update} />
      <ConversationsGroup channel={channel} />
      {update.error !== null && <FieldError>{update.error.message}</FieldError>}
      <RemoveChannelGroup channel={channel} onDeleted={onDeleted} />
    </div>
  );
}

type UpdateMutation = ReturnType<typeof useUpdateChannel>;

function ConnectionGroup({ channel, update }: { channel: ChannelDetail; update: UpdateMutation }) {
  const [copied, setCopied] = useState(false);
  const showWebhook =
    channel.webhookUrl !== null &&
    (channel.provider === "sendblue" ||
      (channel.status.kind === "connected" && channel.status.transport === "webhook"));

  return (
    <SettingGroup title="Connection">
      <SettingRow
        title="Status"
        description={channelStatusDescription(channel.status)}
        control={<ChannelStatusBadge status={channel.status} />}
      />
      {showWebhook && channel.webhookUrl !== null && (
        <SettingRow
          title="Webhook URL"
          description={channel.webhookUrl}
          control={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Copy webhook URL"
              onClick={() => {
                void navigator.clipboard.writeText(channel.webhookUrl ?? "").then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                });
              }}
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
            </Button>
          }
        />
      )}
      <SettingRow
        title="Receive messages"
        description="Turn off to ignore new messages without disconnecting."
        control={
          <Switch
            aria-label="Receive messages"
            checked={channel.enabled}
            disabled={update.isPending}
            onCheckedChange={(enabled) => update.mutate({ enabled })}
          />
        }
      />
    </SettingGroup>
  );
}

function RoutingGroup({ channel, update }: { channel: ChannelDetail; update: UpdateMutation }) {
  const botsQuery = useQuery(botsQueryOptions);
  const bots = botsQuery.data?.bots ?? [];

  return (
    <SettingGroup title="Conversations">
      <SettingRow
        title="Bot"
        description="Messages start turns in this bot. Changing it starts new conversations."
        control={
          <NativeSelect
            aria-label="Bot"
            className="w-36 sm:w-48"
            value={channel.botId}
            disabled={update.isPending}
            onChange={(event) => {
              const bot = bots.find((entry) => entry.id === event.target.value);

              if (bot !== undefined) {
                update.mutate({ botId: bot.id });
              }
            }}
          >
            {bots.map((bot) => (
              <NativeSelectOption key={bot.id} value={bot.id}>
                {bot.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        }
      />
      <SettingRow
        title="Start fresh after"
        description="A new conversation begins when a message arrives after this much quiet. Text /new to start one sooner."
        control={
          <NativeSelect
            aria-label="Start fresh after"
            className="w-36 sm:w-48"
            value={String(channel.inboxResetHours)}
            disabled={update.isPending}
            onChange={(event) => update.mutate({ inboxResetHours: Number(event.target.value) })}
          >
            {CHANNEL_INBOX_RESET_HOURS.map((hours) => (
              <NativeSelectOption key={hours} value={String(hours)}>
                {resetLabel(hours)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        }
      />
    </SettingGroup>
  );
}

function peerTitle(peer: ChannelPeer): string {
  return peer.name ?? peer.id;
}

function SendersGroup({ channel, update }: { channel: ChannelDetail; update: UpdateMutation }) {
  const setPeers = (allowedPeers: ChannelPeer[]) => update.mutate({ allowedPeers });
  const isTelegram = channel.provider === "telegram";

  return (
    <>
      {channel.blockedSenders.length > 0 && (
        <SettingGroup
          title="Waiting for approval"
          description="These people texted the bot but aren't allowed yet. Their messages were ignored."
        >
          {channel.blockedSenders.map(({ peer, lastSeenAt }) => (
            <SettingRow
              key={peer.id}
              title={peerTitle(peer)}
              description={`${peer.id} · ${formatRelative(lastSeenAt)}`}
              control={
                <Button
                  size="xs"
                  variant="outline"
                  disabled={update.isPending}
                  onClick={() => setPeers([...channel.allowedPeers, peer])}
                >
                  <UserPlusIcon className="size-3.5" />
                  <span>Allow</span>
                </Button>
              }
            />
          ))}
        </SettingGroup>
      )}
      <SettingGroup
        title="Allowed senders"
        description={
          isTelegram
            ? "Only these people can text the bot. Message the bot in Telegram, then allow yourself above."
            : "Only these numbers can text the bot."
        }
      >
        {channel.allowedPeers.length === 0 && (
          <div className="px-4 py-3.5 text-xs text-muted-foreground">
            Nobody yet. {isTelegram ? "Send the bot a message to get started." : ""}
          </div>
        )}
        {channel.allowedPeers.map((peer) => (
          <SettingRow
            key={peer.id}
            title={peerTitle(peer)}
            description={peer.name === null ? undefined : peer.id}
            control={
              <Button
                size="xs"
                variant="ghost"
                disabled={update.isPending}
                onClick={() =>
                  setPeers(channel.allowedPeers.filter((entry) => entry.id !== peer.id))
                }
              >
                Remove
              </Button>
            }
          />
        ))}
        {!isTelegram && (
          <AddSenderForm
            pending={update.isPending}
            onAdd={(peer) => setPeers([...channel.allowedPeers, peer])}
          />
        )}
      </SettingGroup>
    </>
  );
}

function AddSenderForm({
  pending,
  onAdd,
}: {
  pending: boolean;
  onAdd: (peer: ChannelPeer) => void;
}) {
  const numberId = useId();
  const nameId = useId();
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    if (number.trim() === "") {
      return;
    }

    onAdd({ id: number.trim(), name: name.trim() === "" ? null : name.trim() });
    setNumber("");
    setName("");
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2 px-4 py-3">
      <Input
        id={numberId}
        aria-label="Phone number or Apple Account email"
        className="min-w-40 flex-1"
        placeholder="+15551234567"
        value={number}
        onChange={(event) => setNumber(event.target.value)}
      />
      <Input
        id={nameId}
        aria-label="Name"
        className="min-w-28 flex-1"
        placeholder="Name (optional)"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" size="sm" variant="outline" disabled={pending || number.trim() === ""}>
        Add
      </Button>
    </form>
  );
}

function ConversationsGroup({ channel }: { channel: ChannelDetail }) {
  if (channel.inboxes.length === 0) {
    return (
      <Empty className="border border-dashed">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessageCircleIcon />
          </EmptyMedia>
          <EmptyTitle>No conversations yet</EmptyTitle>
          <EmptyDescription>
            When an allowed sender texts the bot, their conversation shows up here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <SettingGroup
      title="Active conversations"
      description="Open one to see tool calls and errors. Your replies there aren't texted back."
    >
      {channel.inboxes.map((inbox) => (
        <SettingRow
          key={inbox.peer.id}
          title={peerTitle(inbox.peer)}
          description={`Last message ${formatRelative(inbox.lastMessageAt)}`}
          control={
            <Button
              size="xs"
              variant="outline"
              nativeButton={false}
              render={<Link to="/sessions/$sessionId" params={{ sessionId: inbox.sessionId }} />}
            >
              Open
            </Button>
          }
        />
      ))}
    </SettingGroup>
  );
}

function RemoveChannelGroup({
  channel,
  onDeleted,
}: {
  channel: ChannelDetail;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: async () =>
      expectOk(
        await appClient.channels[":channelId"].$delete({ param: { channelId: channel.id } }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.channels });
      onDeleted();
    },
  });

  return (
    <>
      <SettingGroup title="Danger zone">
        <SettingRow
          title="Remove channel"
          description="Disconnects the provider and forgets its credentials. Conversations stay in the bot."
          control={
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button variant="destructive-outline" size="xs" disabled={remove.isPending} />
                }
              >
                <Trash2Icon className="size-3.5" />
                <span>Remove</span>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove {channel.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Messages to {channel.account ?? "this channel"} will stop reaching your bot.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => remove.mutate()}
                    disabled={remove.isPending}
                  >
                    {remove.isPending ? "Removing…" : "Remove channel"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          }
        />
      </SettingGroup>
      {remove.error !== null && <FieldError>{remove.error.message}</FieldError>}
    </>
  );
}
