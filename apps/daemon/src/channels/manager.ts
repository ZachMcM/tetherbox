import { randomBytes, randomUUID } from "node:crypto";
import {
  CHANNEL_PROVIDER_LABELS,
  CHANNEL_SILENT_REPLY,
  channelCredentialsSchema,
  channelIdSchema,
  channelWebhookPath,
  DEFAULT_CHANNEL_INBOX_RESET_HOURS,
  isValidPeerId,
  RpcError,
  sessionIdSchema,
  type BlockedSender,
  type BotId,
  type ChannelDetail,
  type ChannelHandlers,
  type ChannelId,
  type ChannelPeer,
  type ChannelProvider,
  type ChannelRecord,
  type ChannelStatus,
  type DaemonEvent,
  type PendingMcpElicitation,
  type RunId,
  type RunRecord,
  type SessionId,
  type TurnAttachment,
  type TurnSurface,
} from "@tetherbox/core";
import { z } from "zod";
import type { DaemonConfig } from "../config.ts";
import type { ChannelTable } from "../db/channels.ts";
import type { SessionTable } from "../db/sessions.ts";
import type { DaemonEventBus } from "../events.ts";
import { createKeyedJsonStore } from "../file-store.ts";
import type { McpElicitationStore } from "../sessions/elicitations.ts";
import { resolveSessionAttachments, saveSessionAttachments } from "../sessions/attachments.ts";
import type { SettledTurn, TurnRunner } from "../sessions/turns.ts";
import type { ChannelConnector, InboundMessage } from "./connector.ts";
import { ElicitationDialog } from "./elicitation-dialog.ts";
import { InboxBuffer } from "./inbox-buffer.ts";
import { readPublicUrl } from "./public-url.ts";
import { SendblueConnector } from "./sendblue.ts";
import { TelegramConnector } from "./telegram.ts";

const DEBOUNCE_MS = 2_000;
const RESYNC_MS = 60_000;
const MAX_BLOCKED_SENDERS = 10;
const MAX_SEEN_MESSAGE_IDS = 500;
const HOUR_MS = 60 * 60 * 1000;

const storedCredentialsSchema = z.object({
  credentials: channelCredentialsSchema,
  webhookSecret: z.string().min(32),
});

type StoredCredentials = z.infer<typeof storedCredentialsSchema>;

interface ChannelRuntime {
  connector: ChannelConnector | undefined;
  status: ChannelStatus;
  blocked: Map<string, BlockedSender>;
  seen: Set<string>;
}

interface PendingMessage {
  channelId: ChannelId;
  message: InboundMessage;
}

interface PendingDialogs {
  channelId: ChannelId;
  peerId: string;
  queue: ElicitationDialog[];
}

interface InFlightRun {
  channelId: ChannelId;
  peerId: string;
  inboxKey: string;
  stopTyping: () => void;
}

export interface ChannelManagerDeps {
  config: Pick<DaemonConfig, "dataDir" | "publicUrl" | "sessionsDir">;
  table: ChannelTable;
  sessions: SessionTable;
  events: DaemonEventBus;
  elicitations: Pick<McpElicitationStore, "respond">;
  hasBot(botId: BotId): boolean;
  turns: () => Pick<TurnRunner, "enqueue">;
  connect?: (stored: StoredCredentials) => Promise<ChannelConnector>;
  debounceMs?: number;
}

export type WebhookOutcome = "accepted" | "not_found";

async function connectProvider({
  credentials,
  webhookSecret,
}: StoredCredentials): Promise<ChannelConnector> {
  switch (credentials.provider) {
    case "telegram":
      return TelegramConnector.connect({ botToken: credentials.botToken, webhookSecret });
    case "sendblue":
      return SendblueConnector.connect({ ...credentials, webhookSecret });
    default: {
      const exhaustive: never = credentials;

      return exhaustive;
    }
  }
}

function inboxKey(channelId: ChannelId, peerId: string): string {
  return `${channelId}\0${peerId}`;
}

/** Splits a reply into provider-sized messages, preferring paragraph and line breaks. */
export function splitReply(text: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let rest = text.trim();

  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    const breakAt = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf("\n"));
    const cut = breakAt > maxChars / 2 ? breakAt : maxChars;

    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }

  if (rest !== "") {
    chunks.push(rest);
  }

  return chunks;
}

function replyText(run: RunRecord): string | undefined {
  switch (run.status) {
    case "completed": {
      const text = run.finalText?.trim() ?? "";

      return text === "" || text === CHANNEL_SILENT_REPLY ? undefined : text;
    }
    case "failed":
      return `Something went wrong: ${run.errorMessage}`;
    case "aborted":
    case "queued":
    case "running":
      return undefined;
    default: {
      const exhaustive: never = run;

      return exhaustive;
    }
  }
}

function peerLabel(peer: ChannelPeer): string {
  return peer.name ?? peer.id;
}

/**
 * Connects messaging channels to bots. Each allowed sender gets one inbox session per channel. The
 * daemon texts each finished turn's final reply back, so agents never call a send tool.
 */
export class ChannelManager {
  readonly #deps: ChannelManagerDeps;
  readonly #connect: (stored: StoredCredentials) => Promise<ChannelConnector>;
  readonly #credentials;
  readonly #runtimes = new Map<ChannelId, ChannelRuntime>();
  readonly #inFlight = new Map<RunId, InFlightRun>();
  readonly #activations = new Map<ChannelId, Promise<void>>();
  readonly #buffer: InboxBuffer<PendingMessage>;
  readonly #dialogs = new Map<string, PendingDialogs>();
  #resyncTimer: NodeJS.Timeout | undefined;
  #unsubscribe: (() => void) | undefined;

  constructor(deps: ChannelManagerDeps) {
    this.#deps = deps;
    this.#connect = deps.connect ?? connectProvider;
    this.#credentials = createKeyedJsonStore({
      dir: `${deps.config.dataDir}/channels`,
      keySchema: channelIdSchema,
      valueSchema: storedCredentialsSchema,
    });
    this.#buffer = new InboxBuffer({
      debounceMs: deps.debounceMs ?? DEBOUNCE_MS,
      flush: (_key, items) => {
        void this.#startTurn(items);
      },
    });
  }

  async start(): Promise<void> {
    this.#unsubscribe = this.#deps.events.subscribe((event) => this.#onDaemonEvent(event));
    await Promise.all(this.#deps.table.list().map((channel) => this.#activate(channel.id)));
    this.#resyncTimer = setInterval(() => void this.#resyncAll(), RESYNC_MS);
    this.#resyncTimer.unref();
  }

  async stop(): Promise<void> {
    clearInterval(this.#resyncTimer);
    this.#unsubscribe?.();
    this.#buffer.clear();
    this.#dialogs.clear();

    for (const { stopTyping } of this.#inFlight.values()) {
      stopTyping();
    }

    this.#inFlight.clear();
    await Promise.all([...this.#runtimes.values()].map((runtime) => runtime.connector?.stop()));
  }

  handlers(): ChannelHandlers {
    return {
      list: async () => {
        const publicUrl = await readPublicUrl(this.#deps.config);

        return this.#deps.table.list().map((channel) => this.#detail(channel, publicUrl));
      },
      create: (input) => this.#create(input),
      update: (id, input) => this.#update(id, input),
      delete: (id) => this.#delete(id),
    };
  }

  surfaceFor(sessionId: SessionId): TurnSurface | undefined {
    const inbox = this.#deps.table.findInboxBySession(sessionId);
    const channel = inbox === undefined ? undefined : this.#deps.table.get(inbox.channelId);

    if (inbox === undefined || channel === undefined) {
      return undefined;
    }

    return {
      kind: "channel",
      provider: channel.provider,
      peerName: peerLabel(this.#knownPeer(channel, inbox.peer)),
    };
  }

  handleWebhook(channelId: ChannelId, headers: Headers, body: Buffer): WebhookOutcome {
    const channel = this.#deps.table.get(channelId);
    const runtime = this.#runtimes.get(channelId);

    if (channel === undefined || !channel.enabled || runtime?.connector === undefined) {
      return "not_found";
    }

    const result = runtime.connector.handleWebhook(headers, body);

    if (result.kind === "rejected") {
      return "not_found";
    }

    for (const message of result.messages) {
      this.#receive(channelId, message);
    }

    return "accepted";
  }

  onTurnSettled({ sessionId, trigger, run }: SettledTurn): void {
    const inFlight = this.#inFlight.get(run.id);

    if (inFlight !== undefined) {
      this.#inFlight.delete(run.id);
      inFlight.stopTyping();
    }

    const text = replyText(run);
    const recipient = inFlight ?? this.#recipientFor(sessionId);

    if (recipient !== undefined && trigger.kind !== "user" && text !== undefined) {
      void this.#reply(recipient.channelId, recipient.peerId, text);
    }

    if (inFlight !== undefined) {
      this.#buffer.setBusy(inFlight.inboxKey, false);
    }
  }

  #recipientFor(sessionId: SessionId): { channelId: ChannelId; peerId: string } | undefined {
    const inbox = this.#deps.table.findInboxBySession(sessionId);

    return inbox === undefined ? undefined : { channelId: inbox.channelId, peerId: inbox.peer.id };
  }

  #receive(channelId: ChannelId, message: InboundMessage): void {
    const channel = this.#deps.table.get(channelId);
    const runtime = this.#runtimes.get(channelId);

    if (channel === undefined || runtime === undefined || !channel.enabled) {
      return;
    }

    if (runtime.seen.has(message.messageId)) {
      return;
    }

    runtime.seen.add(message.messageId);

    if (runtime.seen.size > MAX_SEEN_MESSAGE_IDS) {
      const [oldest] = runtime.seen;

      if (oldest !== undefined) {
        runtime.seen.delete(oldest);
      }
    }

    if (!channel.allowedPeers.some((peer) => peer.id === message.peer.id)) {
      this.#recordBlocked(runtime, message.peer);

      return;
    }

    const command = message.text.trim().toLowerCase();

    if (command === "/start") {
      void this.#reply(
        channelId,
        message.peer.id,
        `Connected to ${channel.name}. Send a message to start.`,
      );

      return;
    }

    if (command === "/new") {
      this.#retireInbox(channel, message.peer.id);
      void this.#reply(channelId, message.peer.id, "Started a new conversation.");

      return;
    }

    const key = inboxKey(channelId, message.peer.id);
    const dialog = this.#dialogs.get(key)?.queue[0];

    if (dialog !== undefined) {
      this.#answerDialog(channelId, message.peer.id, dialog, message.text);

      return;
    }

    this.#buffer.push(key, { channelId, message });
  }

  #onDaemonEvent(event: DaemonEvent): void {
    switch (event.kind) {
      case "mcp_elicitation_requested":
        this.#openDialog(event.elicitation);
        break;
      case "mcp_elicitation_resolved":
        this.#closeDialog(event.runId, event.elicitationId);
        break;
      default:
        break;
    }
  }

  #openDialog(elicitation: PendingMcpElicitation): void {
    const recipient = this.#recipientFor(elicitation.sessionId);

    if (recipient === undefined) {
      return;
    }

    const key = inboxKey(recipient.channelId, recipient.peerId);
    const pending = this.#dialogs.get(key) ?? { ...recipient, queue: [] };
    const dialog = new ElicitationDialog(elicitation);

    pending.queue.push(dialog);
    this.#dialogs.set(key, pending);

    if (pending.queue.length === 1) {
      this.#pauseTyping(elicitation.runId);
      void this.#reply(recipient.channelId, recipient.peerId, dialog.opening());
    }
  }

  #closeDialog(runId: RunId, elicitationId: string): void {
    for (const [key, pending] of this.#dialogs) {
      const index = pending.queue.findIndex((dialog) => dialog.id === elicitationId);

      if (index === -1) {
        continue;
      }

      pending.queue.splice(index, 1);
      const next = pending.queue[0];

      if (next === undefined) {
        this.#dialogs.delete(key);
        this.#resumeTyping(runId);
      } else if (index === 0) {
        this.#pauseTyping(next.elicitation.runId);
        void this.#reply(pending.channelId, pending.peerId, next.opening());
      }

      return;
    }
  }

  #answerDialog(
    channelId: ChannelId,
    peerId: string,
    dialog: ElicitationDialog,
    text: string,
  ): void {
    const step = dialog.answer(text);

    if (step.kind === "ask") {
      void this.#reply(channelId, peerId, step.text);

      return;
    }

    try {
      this.#deps.elicitations.respond(dialog.elicitation.sessionId, dialog.id, step.response);
    } catch (error) {
      if (!(error instanceof RpcError)) {
        throw error;
      }

      this.#closeDialog(dialog.elicitation.runId, dialog.id);
    }
  }

  #cancelDialogs(key: string): void {
    const pending = this.#dialogs.get(key);

    if (pending === undefined) {
      return;
    }

    this.#dialogs.delete(key);

    for (const dialog of pending.queue) {
      try {
        this.#deps.elicitations.respond(dialog.elicitation.sessionId, dialog.id, {
          action: "cancel",
        });
      } catch (error) {
        if (!(error instanceof RpcError)) {
          throw error;
        }
      }

      this.#resumeTyping(dialog.elicitation.runId);
    }
  }

  #pauseTyping(runId: RunId): void {
    const inFlight = this.#inFlight.get(runId);

    if (inFlight !== undefined) {
      inFlight.stopTyping();
      inFlight.stopTyping = () => undefined;
    }
  }

  #resumeTyping(runId: RunId): void {
    const inFlight = this.#inFlight.get(runId);

    if (inFlight === undefined) {
      return;
    }

    const connector = this.#runtimes.get(inFlight.channelId)?.connector;

    if (connector !== undefined) {
      inFlight.stopTyping();
      inFlight.stopTyping = connector.startTyping(inFlight.peerId);
    }
  }

  #recordBlocked(runtime: ChannelRuntime, peer: ChannelPeer): void {
    runtime.blocked.delete(peer.id);
    runtime.blocked.set(peer.id, { peer, lastSeenAt: new Date().toISOString() });

    if (runtime.blocked.size > MAX_BLOCKED_SENDERS) {
      const [oldest] = runtime.blocked.keys();

      if (oldest !== undefined) {
        runtime.blocked.delete(oldest);
      }
    }
  }

  #knownPeer(channel: ChannelRecord, peer: ChannelPeer): ChannelPeer {
    const allowed = channel.allowedPeers.find((entry) => entry.id === peer.id);

    return { id: peer.id, name: allowed?.name ?? peer.name };
  }

  async #startTurn(items: readonly PendingMessage[]): Promise<void> {
    const [first] = items;

    if (first === undefined) {
      return;
    }

    const { channelId } = first;
    const channel = this.#deps.table.get(channelId);

    if (channel === undefined || !channel.enabled) {
      return;
    }

    const peer = this.#knownPeer(channel, first.message.peer);
    const key = inboxKey(channelId, peer.id);

    if (!this.#deps.hasBot(channel.botId)) {
      await this.#reply(channelId, peer.id, `The bot "${channel.botId}" isn't loaded right now.`);

      return;
    }

    this.#buffer.setBusy(key, true);

    try {
      const sessionId = this.#inboxSession(channel, peer.id);
      const attachments = await this.#saveMedia(channel, sessionId, items);
      const skipped = items.flatMap(({ message }) =>
        message.media.flatMap((media) => (media.kind === "unsupported" ? [media.description] : [])),
      );
      const text = [
        ...items.map(({ message }) => message.text.trim()).filter((part) => part !== ""),
        ...(skipped.length > 0 ? [`[Couldn't open: ${skipped.join(", ")}]`] : []),
      ].join("\n\n");
      const { run } = this.#deps.turns().enqueue(
        channel.botId,
        {
          kind: "channel",
          provider: channel.provider,
          peerName: peerLabel(peer),
          text,
          attachments,
        },
        { sessionId },
      );

      const stopTyping =
        this.#runtimes.get(channelId)?.connector?.startTyping(peer.id) ?? (() => undefined);

      this.#inFlight.set(run.id, { channelId, peerId: peer.id, inboxKey: key, stopTyping });
      this.#deps.table.upsertInbox({
        channelId,
        peer,
        sessionId,
        lastMessageAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error(`channel ${channelId} could not start a turn`, error);
      this.#buffer.setBusy(key, false);
      await this.#reply(channelId, peer.id, "Something went wrong starting that turn.");
    }
  }

  #inboxSession(channel: ChannelRecord, peerId: string): SessionId {
    const inbox = this.#deps.table.getInbox(channel.id, peerId);
    const session = inbox === undefined ? undefined : this.#deps.sessions.get(inbox.sessionId);
    const idleMs = inbox === undefined ? 0 : Date.now() - Date.parse(inbox.lastMessageAt);

    if (
      inbox !== undefined &&
      session !== undefined &&
      session.botId === channel.botId &&
      idleMs < channel.inboxResetHours * HOUR_MS
    ) {
      return inbox.sessionId;
    }

    this.#retireInbox(channel, peerId);

    return sessionIdSchema.parse(randomUUID());
  }

  #retireInbox(channel: ChannelRecord, peerId: string): void {
    const inbox = this.#deps.table.getInbox(channel.id, peerId);

    if (inbox === undefined) {
      return;
    }

    this.#deps.table.deleteInbox(channel.id, peerId);
    this.#cancelDialogs(inboxKey(channel.id, peerId));
    const archived =
      this.#deps.sessions.get(inbox.sessionId)?.archivedAt === null
        ? this.#deps.sessions.setArchived(inbox.sessionId, true)
        : undefined;

    if (archived !== undefined) {
      this.#deps.events.emit({ kind: "session_updated", session: archived });
    }
  }

  async #saveMedia(
    channel: ChannelRecord,
    sessionId: SessionId,
    items: readonly PendingMessage[],
  ): Promise<TurnAttachment[]> {
    const files: File[] = [];

    for (const { message } of items) {
      for (const media of message.media) {
        if (media.kind !== "download") {
          continue;
        }

        try {
          const file = await media.fetch();

          if (file !== undefined) {
            files.push(file);
          }
        } catch (error) {
          console.warn(`channel ${channel.id} could not download media`, error);
        }
      }
    }

    if (files.length === 0) {
      return [];
    }

    const { sessionsDir } = this.#deps.config;
    const uploaded = await saveSessionAttachments(sessionsDir, channel.botId, sessionId, files);

    return resolveSessionAttachments(
      sessionsDir,
      channel.botId,
      sessionId,
      uploaded.map(({ id }) => id),
    );
  }

  async #reply(channelId: ChannelId, peerId: string, text: string): Promise<void> {
    const connector = this.#runtimes.get(channelId)?.connector;

    if (connector === undefined) {
      return;
    }

    try {
      for (const chunk of splitReply(text, connector.maxMessageChars)) {
        await connector.send(peerId, chunk);
      }
    } catch (error) {
      console.error(`channel ${channelId} could not deliver a reply`, error);
    }
  }

  #activate(channelId: ChannelId): Promise<void> {
    const previous = this.#activations.get(channelId) ?? Promise.resolve();
    const next = previous.then(() => this.#sync(channelId));

    this.#activations.set(channelId, next);
    void next.finally(() => {
      if (this.#activations.get(channelId) === next) {
        this.#activations.delete(channelId);
      }
    });

    return next;
  }

  async #sync(channelId: ChannelId): Promise<void> {
    const channel = this.#deps.table.get(channelId);

    if (channel === undefined) {
      return;
    }

    const runtime: ChannelRuntime = this.#runtimes.get(channel.id) ?? {
      connector: undefined,
      status: { kind: "starting" },
      blocked: new Map(),
      seen: new Set(),
    };

    this.#runtimes.set(channel.id, runtime);

    if (!channel.enabled) {
      const { connector } = runtime;

      runtime.connector = undefined;
      runtime.status = { kind: "disabled" };

      try {
        await connector?.unregister((await this.#webhookTarget(channel.id)).webhookUrl);
      } catch (error) {
        console.warn(`channel ${channel.id} could not remove its provider webhook`, error);
      }

      return;
    }

    try {
      if (runtime.connector === undefined) {
        const stored = await this.#credentials.read(channel.id);

        if (stored === undefined) {
          throw new Error("Channel credentials are missing. Reconnect the channel.");
        }

        runtime.connector = await this.#connect(stored);
      }

      runtime.status = await runtime.connector.sync({
        ...(await this.#webhookTarget(channel.id)),
        onMessage: (message) => this.#receive(channel.id, message),
      });
    } catch (error) {
      runtime.status = {
        kind: "error",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async #webhookTarget(
    channelId: ChannelId,
  ): Promise<{ publicUrl: string | undefined; webhookUrl: string | undefined }> {
    const publicUrl = await readPublicUrl(this.#deps.config);

    return {
      publicUrl,
      webhookUrl:
        publicUrl === undefined ? undefined : `${publicUrl}${channelWebhookPath(channelId)}`,
    };
  }

  async #resyncAll(): Promise<void> {
    await Promise.all(this.#deps.table.list().map((channel) => this.#activate(channel.id)));
  }

  #detail(channel: ChannelRecord, publicUrl: string | undefined): ChannelDetail {
    const runtime = this.#runtimes.get(channel.id);

    return {
      ...channel,
      status: runtime?.status ?? { kind: "starting" },
      webhookUrl: publicUrl === undefined ? null : `${publicUrl}${channelWebhookPath(channel.id)}`,
      inboxes: this.#deps.table
        .listInboxes(channel.id)
        .map(({ channelId: _channelId, ...inbox }) => ({
          ...inbox,
          peer: this.#knownPeer(channel, inbox.peer),
        })),
      blockedSenders: [...(runtime?.blocked.values() ?? [])]
        .filter(({ peer }) => !channel.allowedPeers.some((allowed) => allowed.id === peer.id))
        .toReversed(),
    };
  }

  async #detailWithUrl(channel: ChannelRecord): Promise<ChannelDetail> {
    return this.#detail(channel, await readPublicUrl(this.#deps.config));
  }

  #validatePeers(provider: ChannelProvider, peers: readonly ChannelPeer[]): void {
    const invalid = peers.find((peer) => !isValidPeerId(provider, peer.id));

    if (invalid !== undefined) {
      throw new RpcError(
        400,
        provider === "telegram"
          ? `"${invalid.id}" isn't a Telegram chat ID. Text the bot, then allow the sender from the blocked list.`
          : `"${invalid.id}" isn't an E.164 phone number like +15551234567 or an Apple Account email.`,
      );
    }
  }

  async #connectOrReject(stored: StoredCredentials): Promise<ChannelConnector> {
    try {
      return await this.#connect(stored);
    } catch (error) {
      const label = CHANNEL_PROVIDER_LABELS[stored.credentials.provider];

      throw new RpcError(
        400,
        `${label} rejected these credentials: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  #requireBot(botId: BotId): void {
    if (!this.#deps.hasBot(botId)) {
      throw new RpcError(404, `bot "${botId}" not found`);
    }
  }

  async #create(input: Parameters<ChannelHandlers["create"]>[0]): Promise<ChannelDetail> {
    this.#requireBot(input.botId);
    this.#validatePeers(input.credentials.provider, input.allowedPeers);

    const stored: StoredCredentials = {
      credentials: input.credentials,
      webhookSecret: randomBytes(32).toString("base64url"),
    };
    const connector = await this.#connectOrReject(stored);
    const id = channelIdSchema.parse(randomUUID());

    await this.#credentials.write(id, stored);
    const channel = this.#deps.table.create({
      id,
      provider: input.credentials.provider,
      name: input.name,
      botId: input.botId,
      account: connector.account,
      allowedPeers: input.allowedPeers,
      inboxResetHours: DEFAULT_CHANNEL_INBOX_RESET_HOURS,
    });

    this.#runtimes.set(id, {
      connector,
      status: { kind: "starting" },
      blocked: new Map(),
      seen: new Set(),
    });
    await this.#activate(id);

    return this.#detailWithUrl(channel);
  }

  async #update(
    id: ChannelId,
    { credentials, ...changes }: Parameters<ChannelHandlers["update"]>[1],
  ): Promise<ChannelDetail> {
    const current = this.#requireChannel(id);

    if (changes.botId !== undefined) {
      this.#requireBot(changes.botId);
    }

    if (changes.allowedPeers !== undefined) {
      this.#validatePeers(current.provider, changes.allowedPeers);
    }

    let account = current.account;

    if (credentials !== undefined) {
      if (credentials.provider !== current.provider) {
        throw new RpcError(400, `This channel uses ${CHANNEL_PROVIDER_LABELS[current.provider]}.`);
      }

      const previous = await this.#credentials.read(id);
      const stored: StoredCredentials = {
        credentials,
        webhookSecret: previous?.webhookSecret ?? randomBytes(32).toString("base64url"),
      };
      const connector = await this.#connectOrReject(stored);
      const runtime = this.#runtimes.get(id);

      await runtime?.connector?.stop();
      await this.#credentials.write(id, stored);
      account = connector.account;

      if (runtime !== undefined) {
        runtime.connector = connector;
      }
    }

    const updated = this.#deps.table.update(id, {
      name: changes.name ?? current.name,
      botId: changes.botId ?? current.botId,
      allowedPeers: changes.allowedPeers ?? current.allowedPeers,
      inboxResetHours: changes.inboxResetHours ?? current.inboxResetHours,
      enabled: changes.enabled ?? current.enabled,
      account,
    });

    if (updated === undefined) {
      throw new RpcError(404, `channel "${id}" not found`);
    }

    if (changes.botId !== undefined && changes.botId !== current.botId) {
      for (const inbox of this.#deps.table.listInboxes(id)) {
        this.#retireInbox(updated, inbox.peer.id);
      }
    }

    await this.#activate(id);

    return this.#detailWithUrl(updated);
  }

  async #delete(id: ChannelId): Promise<void> {
    this.#requireChannel(id);
    await this.#activations.get(id);

    const runtime = this.#runtimes.get(id);

    this.#runtimes.delete(id);
    this.#deps.table.delete(id);

    try {
      await runtime?.connector?.unregister((await this.#webhookTarget(id)).webhookUrl);
    } catch (error) {
      console.warn(`channel ${id} could not remove its provider webhook`, error);
    }

    await this.#credentials.delete(id);
  }

  #requireChannel(id: ChannelId): ChannelRecord {
    const channel = this.#deps.table.get(id);

    if (channel === undefined) {
      throw new RpcError(404, `channel "${id}" not found`);
    }

    return channel;
  }
}
