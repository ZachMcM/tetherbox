import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { ProfileId } from "@tetherbox/core";

export function vmSecretsDir(dataDir: string): string {
  return join(dataDir, "secrets");
}

export function profileCredentialsDir(dataDir: string, profileId: ProfileId): string {
  return join(dataDir, "profile-credentials", profileId);
}

export async function deleteProfileCredentials(
  dataDir: string,
  profileId: ProfileId,
): Promise<void> {
  await rm(profileCredentialsDir(dataDir, profileId), { recursive: true, force: true });
}
