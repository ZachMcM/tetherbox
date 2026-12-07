import type { DatabaseSync } from "node:sqlite";
import {
  channelIdSchema,
  channelPeerSchema,
  channelRecordSchema,
  sessionIdSchema,
  type BotId,
  type ChannelId,
  type ChannelInbox,
  type ChannelPeer,
  type ChannelProvider,
  type ChannelRecord,
  type SessionId,
} from "@tetherbox/core";
import { z } from "zod";
import { parseJsonColumn } from "./json-column.ts";

const channelRowSchema = z.object({
  id: z.string(),
  provider: z.string(),
  name: z.string(),
  bot_id: z.string(),
  account: z.string().nullable(),
  allowed_peers_json: z.string(),
  inbox_reset_hours: z.number().int(),
  enabled: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
});

const inboxRowSchema = z.object({
  channel_id: z.string(),
  peer_id: z.string(),
  peer_name: z.string().nullable(),
  session_id: z.string(),
  last_message_at: z.string(),
});

function mapChannelRow(raw: unknown): ChannelRecord {
  const row = channelRowSchema.parse(raw);

  return channelRecordSchema.parse({
    id: row.id,
    provider: row.provider,
    name: row.name,
    botId: row.bot_id,
    account: row.account,
    allowedPeers: parseJsonColumn({
      column: "channels.allowed_peers_json",
      schema: z.array(channelPeerSchema),
      raw: row.allowed_peers_json,
      fallback: [],
    }),
    inboxResetHours: row.inbox_reset_hours,
    enabled: row.enabled !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export interface StoredInbox extends ChannelInbox {
  channelId: ChannelId;
}

function mapInboxRow(raw: unknown, channelId: ChannelId): StoredInbox {
  const row = inboxRowSchema.parse(raw);

  return {
    channelId,
    peer: { id: row.peer_id, name: row.peer_name },
    sessionId: sessionIdSchema.parse(row.session_id),
    lastMessageAt: row.last_message_at,
  };
}

export interface NewChannel {
  id: ChannelId;
  provider: ChannelProvider;
  name: string;
  botId: BotId;
  account: string | null;
  allowedPeers: ChannelPeer[];
  inboxResetHours: number;
}

export type ChannelChanges = Partial<
  Pick<ChannelRecord, "name" | "botId" | "account" | "allowedPeers" | "inboxResetHours" | "enabled">
>;

export class ChannelTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  list(): ChannelRecord[] {
    return this.#db.prepare("SELECT * FROM channels ORDER BY created_at").all().map(mapChannelRow);
  }

  get(id: ChannelId): ChannelRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM channels WHERE id = ?").get(id);

    return row === undefined ? undefined : mapChannelRow(row);
  }

  create(channel: NewChannel): ChannelRecord {
    const now = new Date().toISOString();

    this.#db
      .prepare(
        `INSERT INTO channels (id, provider, name, bot_id, account, allowed_peers_json, inbox_reset_hours, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .run(
        channel.id,
        channel.provider,
        channel.name,
        channel.botId,
        channel.account,
        JSON.stringify(channel.allowedPeers),
        channel.inboxResetHours,
        now,
        now,
      );

    return { ...channel, enabled: true, createdAt: now, updatedAt: now };
  }

  update(id: ChannelId, changes: ChannelChanges): ChannelRecord | undefined {
    const current = this.get(id);

    if (current === undefined) {
      return undefined;
    }

    const next = { ...current, ...changes, updatedAt: new Date().toISOString() };

    this.#db
      .prepare(
        `UPDATE channels SET name = ?, bot_id = ?, account = ?, allowed_peers_json = ?, inbox_reset_hours = ?, enabled = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.botId,
        next.account,
        JSON.stringify(next.allowedPeers),
        next.inboxResetHours,
        next.enabled ? 1 : 0,
        next.updatedAt,
        id,
      );

    return next;
  }

  delete(id: ChannelId): boolean {
    return Number(this.#db.prepare("DELETE FROM channels WHERE id = ?").run(id).changes) > 0;
  }

  listInboxes(channelId: ChannelId): StoredInbox[] {
    return this.#db
      .prepare("SELECT * FROM channel_inboxes WHERE channel_id = ? ORDER BY last_message_at DESC")
      .all(channelId)
      .map((row) => mapInboxRow(row, channelId));
  }

  getInbox(channelId: ChannelId, peerId: string): StoredInbox | undefined {
    const row = this.#db
      .prepare("SELECT * FROM channel_inboxes WHERE channel_id = ? AND peer_id = ?")
      .get(channelId, peerId);

    return row === undefined ? undefined : mapInboxRow(row, channelId);
  }

  findInboxBySession(sessionId: SessionId): StoredInbox | undefined {
    const row = this.#db
      .prepare(
        `SELECT i.* FROM channel_inboxes i JOIN channels c ON c.id = i.channel_id
         WHERE i.session_id = ?`,
      )
      .get(sessionId);

    return row === undefined
      ? undefined
      : mapInboxRow(row, channelIdSchema.parse(inboxRowSchema.parse(row).channel_id));
  }

  upsertInbox(inbox: StoredInbox): void {
    this.#db
      .prepare(
        `INSERT INTO channel_inboxes (channel_id, peer_id, peer_name, session_id, last_message_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (channel_id, peer_id) DO UPDATE SET
           peer_name = excluded.peer_name,
           session_id = excluded.session_id,
           last_message_at = excluded.last_message_at`,
      )
      .run(inbox.channelId, inbox.peer.id, inbox.peer.name, inbox.sessionId, inbox.lastMessageAt);
  }

  deleteInbox(channelId: ChannelId, peerId: string): void {
    this.#db
      .prepare("DELETE FROM channel_inboxes WHERE channel_id = ? AND peer_id = ?")
      .run(channelId, peerId);
  }
}
