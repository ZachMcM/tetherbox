import type { DatabaseSync } from "node:sqlite";
import {
  integrationKey,
  integrationRefSchema,
  profileIdSchema,
  type IntegrationKey,
  type IntegrationRef,
  type ProfileId,
} from "@tetherbox/core";
import { z } from "zod";

const keyRow = z.object({ integration_key: z.string() }).transform(({ integration_key }) => {
  const [kind, name] = integration_key.split("/");

  return integrationRefSchema.parse(kind === "mcp" ? { kind, name } : { kind, id: name });
});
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

  refs(): IntegrationRef[] {
    return this.#db
      .prepare("SELECT DISTINCT integration_key FROM profile_integrations")
      .all()
      .map((row) => keyRow.parse(row));
  }

  enabledKeys(profile: ProfileId): Set<IntegrationKey> {
    const rows = this.#db
      .prepare(
        "SELECT integration_key FROM profile_integrations WHERE profile_id = ? AND enabled = 1",
      )
      .all(profile);

    return new Set(rows.map((row) => integrationKey(keyRow.parse(row))));
  }

  setInitialEnablement(key: IntegrationKey, onlyProfile?: ProfileId): void {
    this.#db
      .prepare(
        `INSERT INTO profile_integrations (profile_id, integration_key, enabled)
       SELECT profile_id, ?, CASE WHEN ? IS NULL OR profile_id = ? THEN 1 ELSE 0 END FROM profiles
       WHERE true
       ON CONFLICT (profile_id, integration_key) DO UPDATE SET enabled = excluded.enabled`,
      )
      .run(key, onlyProfile ?? null, onlyProfile ?? null);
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
