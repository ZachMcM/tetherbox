import { PROFILE_HOMES_DIR, type ProfileId } from "@tetherbox/core";
import type { AgentProcessRunner } from "./agent-process.ts";

const SEED_TIMEOUT_MS = 10 * 60_000;

const SEED_SCRIPT = `set -u
root="$TETHERBOX_AGENT_HOME/${PROFILE_HOMES_DIR}"
marker="$root/.seeded"
if [ -e "$marker" ]; then exit 0; fi
mkdir -p "$root" || exit 1
copy() { cp -an "$1" "$2/" || echo "could not copy $1 for $id" >&2; }
for id in "$@"; do
  home="$root/$id/home"
  (umask 077 && mkdir -p "$home/.local/share") || exit 1
  for entry in "$TETHERBOX_AGENT_HOME"/.[!.]* "$TETHERBOX_AGENT_HOME"/..?*; do
    case "\${entry##*/}" in .local|.cache|.npm|.agent-browser|.ssh) continue ;; esac
    if [ -e "$entry" ]; then copy "$entry" "$home"; fi
  done
  for entry in "$TETHERBOX_AGENT_HOME"/.local/share/*; do
    case "\${entry##*/}" in tetherbox) continue ;; esac
    if [ -e "$entry" ]; then copy "$entry" "$home/.local/share"; fi
  done
  if [ -e "$TETHERBOX_AGENT_HOME/.local/state" ]; then
    copy "$TETHERBOX_AGENT_HOME/.local/state" "$home/.local"
  fi
done
touch "$marker"`;

/**
 * Copies the agent user's CLI config into each existing profile's HOME once, without replacing
 * files a profile already has. Profiles created later start empty.
 */
export async function seedProfileHomes(
  runner: AgentProcessRunner,
  profileIds: readonly ProfileId[],
): Promise<void> {
  const result = await runner.capture(["sh", "-c", SEED_SCRIPT, "_", ...profileIds], {
    timeoutMs: SEED_TIMEOUT_MS,
  });

  if (result.code !== 0 || result.stderr.trim() !== "") {
    console.warn(`seeding profile homes: ${result.stderr.trim()}`);
  }
}

export async function deleteProfileHome(
  runner: AgentProcessRunner,
  profileId: ProfileId,
): Promise<void> {
  const result = await runner.capture([
    "sh",
    "-c",
    `dir="$TETHERBOX_AGENT_HOME/${PROFILE_HOMES_DIR}/$1"; chmod -R u+w "$dir" 2>/dev/null; rm -rf "$dir"`,
    "_",
    profileId,
  ]);

  if (result.code !== 0) {
    console.warn(`could not delete the HOME of profile ${profileId}: ${result.stderr.trim()}`);
  }
}
