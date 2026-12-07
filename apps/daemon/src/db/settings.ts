import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_MAX_CONCURRENT_TURNS,
  initialOnboardingState,
  maxConcurrentTurnsSchema,
  modelSelectionSchema,
  onboardingStateSchema,
  timezoneSchema,
  type AppSettings,
  type UpdateAppSettingsInput,
} from "@tetherbox/core";
import { z } from "zod";
import { parseJsonColumn } from "./json-column.ts";

const appSettingRowSchema = z.object({
  key: z.string(),
  value_json: z.string(),
});

const valueJsonRowSchema = z.object({
  value_json: z.string(),
});

const TELEMETRY_INSTALL_ID_KEY = "telemetry_install_id";
const TELEMETRY_BOT_SALT_KEY = "telemetry_bot_salt";

export type StoredAppSettings = Omit<AppSettings, "telemetryDisabledReason">;

export interface TelemetryIds {
  installId: string;
  botSalt: string;
}

export class AppSettingsTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  get(): StoredAppSettings {
    const rows = this.#db
      .prepare("SELECT key, value_json FROM app_settings")
      .all()
      .map((raw) => appSettingRowSchema.parse(raw));
    const map = new Map(rows.map((row) => [row.key, row.value_json]));

    const defaultModel = parseJsonColumn({
      column: "app_settings.default_model",
      schema: modelSelectionSchema.nullable(),
      raw: map.get("default_model"),
      fallback: null,
    });
    const onboarding = parseJsonColumn({
      column: "app_settings.onboarding",
      schema: onboardingStateSchema,
      raw: map.get("onboarding"),
      fallback: initialOnboardingState,
    });
    const timezone = parseJsonColumn({
      column: "app_settings.timezone",
      schema: timezoneSchema.nullable(),
      raw: map.get("timezone"),
      fallback: null,
    });
    const telemetryEnabled = parseJsonColumn({
      column: "app_settings.telemetry_enabled",
      schema: z.boolean(),
      raw: map.get("telemetry_enabled"),
      fallback: true,
    });

    const maxConcurrentTurns = parseJsonColumn({
      column: "app_settings.max_concurrent_turns",
      schema: maxConcurrentTurnsSchema,
      raw: map.get("max_concurrent_turns"),
      fallback: DEFAULT_MAX_CONCURRENT_TURNS,
    });

    return { defaultModel, onboarding, timezone, telemetryEnabled, maxConcurrentTurns };
  }

  userTimezone(): string {
    return this.get().timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  getOrCreateTelemetryIds(): TelemetryIds {
    return {
      installId: this.#getOrCreateUuid(TELEMETRY_INSTALL_ID_KEY),
      botSalt: this.#getOrCreateUuid(TELEMETRY_BOT_SALT_KEY),
    };
  }

  update(input: UpdateAppSettingsInput): StoredAppSettings {
    const now = new Date().toISOString();
    const upsert = this.#db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`,
    );

    if (input.defaultModel !== undefined) {
      upsert.run("default_model", JSON.stringify(input.defaultModel), now);
    }

    if (input.onboarding !== undefined) {
      upsert.run("onboarding", JSON.stringify(input.onboarding), now);
    }

    if (input.timezone !== undefined) {
      upsert.run("timezone", JSON.stringify(input.timezone), now);
    }

    if (input.telemetryEnabled !== undefined) {
      upsert.run("telemetry_enabled", JSON.stringify(input.telemetryEnabled), now);
    }

    if (input.maxConcurrentTurns !== undefined) {
      upsert.run("max_concurrent_turns", JSON.stringify(input.maxConcurrentTurns), now);
    }

    return this.get();
  }

  #getOrCreateUuid(key: string): string {
    const row = this.#db.prepare("SELECT value_json FROM app_settings WHERE key = ?").get(key);

    if (row !== undefined) {
      const parsed = parseJsonColumn({
        column: `app_settings.${key}`,
        schema: z.uuid(),
        raw: valueJsonRowSchema.parse(row).value_json,
        fallback: null,
      });

      if (parsed !== null) {
        return parsed;
      }
    }

    const id = randomUUID();
    const now = new Date().toISOString();

    this.#db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(id), now);

    return id;
  }
}
