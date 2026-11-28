import type { DatabaseSync } from "node:sqlite";
import {
  integrationKindSchema,
  profileIdSchema,
  type IntegrationKind,
  type ProfileId,
} from "@tetherbox/core";
import { z } from "zod";

const integrationCopyRowSchema = z.object({
  profile_id: profileIdSchema,
  name: z.string(),
  kind: integrationKindSchema,
  source_profile_id: profileIdSchema,
  source_hash: z.string(),
});

export interface IntegrationCopy {
  profileId: ProfileId;
  name: string;
  kind: IntegrationKind;
  sourceProfileId: ProfileId;
  sourceHash: string;
}

function toCopy(raw: unknown): IntegrationCopy {
  const row = integrationCopyRowSchema.parse(raw);

  return {
    profileId: row.profile_id,
    name: row.name,
    kind: row.kind,
    sourceProfileId: row.source_profile_id,
    sourceHash: row.source_hash,
  };
}

export class IntegrationCopyTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  listForProfile(profileId: ProfileId): IntegrationCopy[] {
    return this.#db
      .prepare(
        `SELECT profile_id, name, kind, source_profile_id, source_hash
         FROM integration_copies WHERE profile_id = ?`,
      )
      .all(profileId)
      .map(toCopy);
  }

  upsert(copy: IntegrationCopy): void {
    this.#db
      .prepare(
        `INSERT INTO integration_copies
           (profile_id, name, kind, source_profile_id, source_hash, copied_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (profile_id, kind, name) DO UPDATE SET
           source_profile_id = excluded.source_profile_id,
           source_hash = excluded.source_hash,
           copied_at = excluded.copied_at`,
      )
      .run(
        copy.profileId,
        copy.name,
        copy.kind,
        copy.sourceProfileId,
        copy.sourceHash,
        new Date().toISOString(),
      );
  }

  delete({
    profileId,
    kind,
    name,
  }: {
    profileId: ProfileId;
    kind: IntegrationKind;
    name: string;
  }): void {
    this.#db
      .prepare("DELETE FROM integration_copies WHERE profile_id = ? AND kind = ? AND name = ?")
      .run(profileId, kind, name);
  }

  deleteByProfile(profileId: ProfileId): void {
    this.#db.prepare("DELETE FROM integration_copies WHERE profile_id = ?").run(profileId);
  }

  deleteBySourceProfile(profileId: ProfileId): void {
    this.#db.prepare("DELETE FROM integration_copies WHERE source_profile_id = ?").run(profileId);
  }
}
