import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IntegrationRef, ModelSelection, ProfileId, TurnTrigger } from "@tetherbox/core";
import { getStarter } from "@tetherbox/starters";
import { z } from "zod";
import type { TelemetryConfig } from "./config.ts";
import type { PollJobTable } from "./db/poll-jobs.ts";
import type { ReminderTable } from "./db/reminders.ts";
import type { AppSettingsTable, TelemetryIds } from "./db/settings.ts";
import { integrationRefs, type IntegrationRegistry } from "./profiles/integrations.ts";
import type { ProfileRegistry } from "./profiles/registry.ts";

const HEARTBEAT_INTERVAL_MS = 24 * 60 * 60 * 1000;
const CAPTURE_TIMEOUT_MS = 3_000;

function readDaemonVersion(): string {
  try {
    return z
      .object({ version: z.string() })
      .parse(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))).version;
  } catch {
    return "unknown";
  }
}

export type TurnTelemetryStatus = "completed" | "failed" | "aborted" | "timed_out";

export interface TurnCompletedTelemetryInput {
  profileId: ProfileId;
  model: ModelSelection;
  triggerKind: TurnTrigger["kind"];
  status: TurnTelemetryStatus;
  enabledIntegrations: readonly IntegrationRef[];
}

export interface TelemetryDeps {
  config: TelemetryConfig;
  settings: AppSettingsTable;
  registry: ProfileRegistry;
  integrations: IntegrationRegistry;
  pollJobs: PollJobTable;
  reminders: ReminderTable;
}

function classifyIntegrations(refs: readonly IntegrationRef[]): {
  starterIds: string[];
  customCount: number;
} {
  const starterIds: string[] = [];
  let customCount = 0;

  for (const ref of refs) {
    const id = ref.kind === "mcp" ? ref.name : ref.id;
    const starter = getStarter(id);

    if (starter !== undefined && starter.kind === ref.kind) {
      starterIds.push(starter.id);
    } else {
      customCount += 1;
    }
  }

  return { starterIds: starterIds.toSorted(), customCount };
}

function hashProfileId(salt: string, profileId: ProfileId): string {
  return createHash("sha256").update(`${salt}:${profileId}`).digest("hex").slice(0, 16);
}

export class Telemetry {
  readonly #deps: TelemetryDeps;
  readonly #version: string;
  #ids: TelemetryIds | undefined;
  #heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  #stopController = new AbortController();
  #stopped = false;

  constructor(deps: TelemetryDeps) {
    this.#deps = deps;
    this.#version = readDaemonVersion();
  }

  start(): void {
    this.stop();

    if (this.#deps.config.kind !== "enabled") {
      return;
    }

    this.#stopped = false;
    this.#stopController = new AbortController();
    this.#captureHeartbeat();
    this.#heartbeatTimer = setInterval(() => {
      this.#captureHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);
    this.#heartbeatTimer.unref();
  }

  stop(): void {
    this.#stopped = true;
    this.#stopController.abort();

    if (this.#heartbeatTimer !== undefined) {
      clearInterval(this.#heartbeatTimer);
      this.#heartbeatTimer = undefined;
    }
  }

  captureTurnCompleted(input: TurnCompletedTelemetryInput): void {
    try {
      if (!this.#isEnabled()) {
        return;
      }

      const { profileSalt } = this.#getIds();
      const { starterIds, customCount } = classifyIntegrations(input.enabledIntegrations);

      this.#capture("turn_completed", {
        profile_hash: hashProfileId(profileSalt, input.profileId),
        provider: input.model.provider,
        model_id: input.model.id,
        trigger_kind: input.triggerKind,
        status: input.status,
        enabled_starters: starterIds,
        custom_enabled_count: customCount,
      });
    } catch {}
  }

  #captureHeartbeat(): void {
    try {
      if (!this.#isEnabled()) {
        return;
      }

      const profiles = this.#deps.registry.all();
      const { starterIds, customCount } = classifyIntegrations(
        integrationRefs(this.#deps.integrations.current()),
      );

      let cronJobCount = 0;
      let webhookCount = 0;

      for (const profile of profiles) {
        cronJobCount += profile.cron.size;
        webhookCount += profile.webhooks.size;
      }

      this.#capture("instance_heartbeat", {
        version: this.#version,
        profile_count: profiles.length,
        installed_starters: starterIds,
        custom_integration_count: customCount,
        cron_job_count: cronJobCount,
        webhook_count: webhookCount,
        poll_job_count: this.#deps.pollJobs.count(),
        reminder_count: this.#deps.reminders.count(),
      });
    } catch {}
  }

  #isEnabled(): boolean {
    return (
      !this.#stopped &&
      this.#deps.config.kind === "enabled" &&
      this.#deps.settings.get().telemetryEnabled
    );
  }

  #getIds(): TelemetryIds {
    this.#ids ??= this.#deps.settings.getOrCreateTelemetryIds();

    return this.#ids;
  }

  #capture(event: string, properties: Record<string, unknown>): void {
    if (this.#stopped || this.#deps.config.kind !== "enabled") {
      return;
    }

    const { endpoint, apiKey } = this.#deps.config;
    const { installId } = this.#getIds();

    void fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        event,
        distinct_id: installId,
        properties: {
          $ip: null,
          $process_person_profile: false,
          ...properties,
        },
      }),
      signal: AbortSignal.any([
        this.#stopController.signal,
        AbortSignal.timeout(CAPTURE_TIMEOUT_MS),
      ]),
    })
      .then((response) => response.body?.cancel())
      .catch(() => {});
  }
}
