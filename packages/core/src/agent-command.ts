import type { ProfileId } from "./ids.ts";

export const AGENT_SYSTEM_PATH = "/usr/local/bin:/usr/bin:/bin";

export const PROFILE_HOMES_DIR = ".local/share/tetherbox/profiles";

/**
 * Runs `$2...` as the agent user with the shared `~/.local/bin` on PATH. When `$1` names a home
 * directory relative to the agent user's home, HOME moves there so CLI logins stay per profile.
 * TETHERBOX_AGENT_HOME keeps the real home, and `~/.ssh` stays shared because SSH reaches the
 * user's machines rather than a per-profile account.
 */
const AGENT_WRAPPER = [
  `export PATH="$HOME/.local/bin:${AGENT_SYSTEM_PATH}" TETHERBOX_AGENT_HOME="$HOME"`,
  'if [ -n "$1" ]; then HOME="$HOME/$1"; (umask 077 && mkdir -p "$HOME") || exit 1; export HOME; fi',
  'if [ ! -e "$HOME/.ssh" ] && [ -d "$TETHERBOX_AGENT_HOME/.ssh" ]; then ln -s "$TETHERBOX_AGENT_HOME/.ssh" "$HOME/.ssh"; fi',
  "shift",
  'exec "$@"',
].join("; ");

export interface AgentCommandOptions {
  readonly user: string | undefined;
  readonly profileId?: ProfileId | undefined;
  readonly command: readonly string[];
}

export function buildAgentCommand({
  user,
  profileId,
  command,
}: AgentCommandOptions): readonly [string, string[]] {
  const home = profileId !== undefined ? `${PROFILE_HOMES_DIR}/${profileId}/home` : "";
  const args = ["-c", AGENT_WRAPPER, "_", home, ...command];

  return user === undefined
    ? ["sh", args]
    : ["sudo", ["-n", "-H", "-u", user, "--", "sh", ...args]];
}
