import { PROFILE_HOMES_DIR, type ProfileId } from "@tetherbox/core";
import type { AgentProcessRunner } from "./agent-process.ts";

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

export async function copyCliLogin({
  runner,
  from,
  to,
  configPaths,
}: {
  runner: AgentProcessRunner;
  from: ProfileId;
  to: ProfileId;
  configPaths: readonly string[];
}): Promise<void> {
  const result = await runner.capture(
    [
      "sh",
      "-c",
      `set -eu
root="$TETHERBOX_AGENT_HOME/${PROFILE_HOMES_DIR}"
src="$root/$1/home"
dst="$root/$2/home"
shift 2
copied=0
for path in "$@"; do
  if [ -e "$src/$path" ]; then
    (umask 077 && mkdir -p "$(dirname "$dst/$path")")
    rm -rf "$dst/$path"
    cp -a "$src/$path" "$dst/$path"
    copied=1
  fi
done
if [ "$copied" = 0 ]; then
  echo "the other profile has no login files to copy" >&2
  exit 1
fi`,
      "_",
      from,
      to,
      ...configPaths,
    ],
    { profileId: to },
  );

  if (result.code !== 0) {
    throw new Error(`could not copy the CLI login: ${result.stderr.trim()}`);
  }
}
