import { dirname, resolve } from "node:path";
import { z } from "zod";

const envSchema = z.object({
  TETHERBOX_DATA_DIR: z.string().default("/var/lib/tetherbox"),
  TETHERBOX_PROFILES_DIR: z.string().default("/srv/tetherbox/profiles"),
  TETHERBOX_INTEGRATIONS_DIR: z.string().default("/srv/tetherbox/integrations"),
  TETHERBOX_SESSIONS_DIR: z.string().default("/srv/tetherbox/sessions"),
  TETHERBOX_SOCKET: z.string().default("/run/tetherbox/internal.sock"),
  TETHERBOX_PUBLIC_HOST: z.string().default("127.0.0.1"),
  TETHERBOX_PUBLIC_PORT: z.coerce.number().int().positive().default(8787),
  TETHERBOX_APP_HOST: z.string().default("127.0.0.1"),
  TETHERBOX_APP_PORT: z.coerce.number().int().positive().default(8788),
  TETHERBOX_LLM_OAUTH_LOOPBACK: z.stringbool().default(true),
  TETHERBOX_WEB_DIR: z.string().min(1).optional(),
  TETHERBOX_AGENT_USER: z.string().min(1).optional(),
  TETHERBOX_AGENT_ENTRY: z.string().default("/opt/tetherbox/apps/agent/dist/main.mjs"),
  TETHERBOX_TURN_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(900),
});

export interface DaemonConfig {
  dataDir: string;
  profilesDir: string;
  integrationsDir: string;
  sessionsDir: string;
  socketPath: string;
  publicHost: string;
  publicPort: number;
  appHost: string;
  appPort: number;
  llmOAuthLoopback: boolean;
  webDir: string | undefined;
  agent: { user: string | undefined; entry: string; browserBin: string; timeoutMs: number };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): DaemonConfig {
  const parsed = envSchema.parse(env);

  return {
    dataDir: parsed.TETHERBOX_DATA_DIR,
    profilesDir: parsed.TETHERBOX_PROFILES_DIR,
    integrationsDir: resolve(parsed.TETHERBOX_INTEGRATIONS_DIR),
    sessionsDir: parsed.TETHERBOX_SESSIONS_DIR,
    socketPath: parsed.TETHERBOX_SOCKET,
    publicHost: parsed.TETHERBOX_PUBLIC_HOST,
    publicPort: parsed.TETHERBOX_PUBLIC_PORT,
    appHost: parsed.TETHERBOX_APP_HOST,
    appPort: parsed.TETHERBOX_APP_PORT,
    llmOAuthLoopback: parsed.TETHERBOX_LLM_OAUTH_LOOPBACK,
    webDir: parsed.TETHERBOX_WEB_DIR,
    agent: {
      user: parsed.TETHERBOX_AGENT_USER,
      entry: parsed.TETHERBOX_AGENT_ENTRY,
      browserBin: resolve(dirname(parsed.TETHERBOX_AGENT_ENTRY), "..", "bin", "agent-browser"),
      timeoutMs: parsed.TETHERBOX_TURN_TIMEOUT_SECONDS * 1000,
    },
  };
}
