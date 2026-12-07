import { resolve } from "node:path";
import { z } from "zod";

const DEFAULT_TELEMETRY_ENDPOINT = "https://us.i.posthog.com/capture/";
const DEFAULT_TELEMETRY_API_KEY = "phc_ovoHxTA9r6BQBvNpbyTdDKPmmHcVgo4wRjSX297J3CQw";

function emptyToUndefined(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

function isDoNotTrackEnabled(value: string | undefined): boolean {
  if (value === undefined) {
    return false;
  }

  const normalized = value.trim().toLowerCase();

  return normalized !== "" && normalized !== "0" && normalized !== "false";
}

export type TelemetryConfig =
  | { kind: "enabled"; endpoint: string; apiKey: string }
  | { kind: "disabled"; reason: "env" | "unconfigured" };

const envSchema = z.object({
  TETHERBOX_DATA_DIR: z.string().default("/var/lib/tetherbox"),
  TETHERBOX_BOTS_DIR: z.string().default("/srv/tetherbox/bots"),
  TETHERBOX_INTEGRATIONS_DIR: z.string().default("/srv/tetherbox/integrations"),
  TETHERBOX_SESSIONS_DIR: z.string().default("/srv/tetherbox/sessions"),
  TETHERBOX_SOCKET: z.string().default("/run/tetherbox/internal.sock"),
  TETHERBOX_PUBLIC_HOST: z.string().default("127.0.0.1"),
  TETHERBOX_PUBLIC_PORT: z.coerce.number().int().positive().default(8787),
  TETHERBOX_PUBLIC_URL: z.preprocess(emptyToUndefined, z.url({ protocol: /^https$/ }).optional()),
  TETHERBOX_APP_HOST: z.string().default("127.0.0.1"),
  TETHERBOX_APP_PORT: z.coerce.number().int().positive().default(8788),
  TETHERBOX_LLM_OAUTH_LOOPBACK: z.stringbool().default(true),
  TETHERBOX_WEB_DIR: z.string().min(1).optional(),
  TETHERBOX_AGENT_USER: z.string().min(1).optional(),
  TETHERBOX_AGENT_ENTRY: z.string().default("/opt/tetherbox/apps/agent/dist/main.mjs"),
  TETHERBOX_TURN_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(900),
  TETHERBOX_TELEMETRY: z.preprocess(emptyToUndefined, z.stringbool().default(true)),
  TETHERBOX_TELEMETRY_ENDPOINT: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).default(DEFAULT_TELEMETRY_ENDPOINT),
  ),
  TETHERBOX_TELEMETRY_API_KEY: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default(DEFAULT_TELEMETRY_API_KEY),
  ),
  DO_NOT_TRACK: z.string().optional(),
});

export interface DaemonConfig {
  dataDir: string;
  botsDir: string;
  integrationsDir: string;
  sessionsDir: string;
  socketPath: string;
  publicHost: string;
  publicPort: number;
  /** Fixed public base URL. When unset, the daemon reads `public-url` in the data dir, which the VM installer writes while Funnel is on. */
  publicUrl: string | undefined;
  appHost: string;
  appPort: number;
  llmOAuthLoopback: boolean;
  webDir: string | undefined;
  agent: { user: string | undefined; entry: string; timeoutMs: number };
  telemetry: TelemetryConfig;
}

function resolveTelemetryConfig(parsed: z.infer<typeof envSchema>): TelemetryConfig {
  if (!parsed.TETHERBOX_TELEMETRY || isDoNotTrackEnabled(parsed.DO_NOT_TRACK)) {
    return { kind: "disabled", reason: "env" };
  }

  return {
    kind: "enabled",
    endpoint: parsed.TETHERBOX_TELEMETRY_ENDPOINT,
    apiKey: parsed.TETHERBOX_TELEMETRY_API_KEY,
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): DaemonConfig {
  const parsed = envSchema.parse(env);

  return {
    dataDir: parsed.TETHERBOX_DATA_DIR,
    botsDir: parsed.TETHERBOX_BOTS_DIR,
    integrationsDir: resolve(parsed.TETHERBOX_INTEGRATIONS_DIR),
    sessionsDir: parsed.TETHERBOX_SESSIONS_DIR,
    socketPath: parsed.TETHERBOX_SOCKET,
    publicHost: parsed.TETHERBOX_PUBLIC_HOST,
    publicPort: parsed.TETHERBOX_PUBLIC_PORT,
    publicUrl: parsed.TETHERBOX_PUBLIC_URL,
    appHost: parsed.TETHERBOX_APP_HOST,
    appPort: parsed.TETHERBOX_APP_PORT,
    llmOAuthLoopback: parsed.TETHERBOX_LLM_OAUTH_LOOPBACK,
    webDir: parsed.TETHERBOX_WEB_DIR,
    agent: {
      user: parsed.TETHERBOX_AGENT_USER,
      entry: parsed.TETHERBOX_AGENT_ENTRY,
      timeoutMs: parsed.TETHERBOX_TURN_TIMEOUT_SECONDS * 1000,
    },
    telemetry: resolveTelemetryConfig(parsed),
  };
}
