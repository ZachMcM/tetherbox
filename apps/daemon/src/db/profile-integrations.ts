import type { DatabaseSync } from "node:sqlite";
import { profileIdSchema, type IntegrationKey, type ProfileId } from "@tetherbox/core";
import { z } from "zod";

const profileRow = z.object({ profile_id: profileIdSchema });

export class ProfileIntegrationTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  reconcile(key: IntegrationKey, origin?: ProfileId): void {
    const existing = this.#db
      .prepare("SELECT 1 FROM profile_integrations WHERE integration_key = ? LIMIT 1")
      .get(key);
    const onlyOrigin = existing === undefined ? origin : undefined;

    this.#db
      .prepare(
        `INSERT INTO profile_integrations (profile_id, integration_key, enabled)
       SELECT profile_id, ?, CASE WHEN ? IS NULL OR profile_id = ? THEN 1 ELSE 0 END FROM profiles
       WHERE true
       ON CONFLICT (profile_id, integration_key) DO NOTHING`,
      )
      .run(key, onlyOrigin ?? null, onlyOrigin ?? null);
  }

  enabledProfiles(key: IntegrationKey): ProfileId[] {
    return this.#db
      .prepare(
        "SELECT profile_id FROM profile_integrations WHERE integration_key = ? AND enabled = 1 ORDER BY profile_id",
      )
      .all(key)
      .map((row) => profileRow.parse(row).profile_id);
  }

  set(profile: ProfileId, key: IntegrationKey, enabled: boolean): void {
    this.#db
      .prepare(
        `INSERT INTO profile_integrations (profile_id, integration_key, enabled) VALUES (?, ?, ?)
       ON CONFLICT (profile_id, integration_key) DO UPDATE SET enabled = excluded.enabled`,
      )
      .run(profile, key, Number(enabled));
  }

  remove(key: IntegrationKey): void {
    this.#db.prepare("DELETE FROM profile_integrations WHERE integration_key = ?").run(key);
  }
}
