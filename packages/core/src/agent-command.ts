export const AGENT_SYSTEM_PATH = "/opt/tetherbox/current/node/bin:/usr/local/bin:/usr/bin:/bin";

export interface AgentCommandOptions {
  readonly user: string | undefined;
  readonly command: readonly string[];
}

export function buildAgentCommand({
  user,
  command,
}: AgentCommandOptions): readonly [string, string[]] {
  const args = [
    "-c",
    `export PATH="$HOME/.local/bin:${AGENT_SYSTEM_PATH}"; exec "$@"`,
    "_",
    ...command,
  ];

  return user === undefined
    ? ["sh", args]
    : ["sudo", ["-n", "-H", "-u", user, "--", "sh", ...args]];
}
