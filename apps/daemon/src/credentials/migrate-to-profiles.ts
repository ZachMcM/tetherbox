import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  oauthProviders,
  profileIdSchema,
  type ProfileId,
  type SecretBinding,
  type SecretKey,
} from "@tetherbox/core";
import { isMissing, pathExists } from "../file-store.ts";
import { createOAuthFileStore } from "./oauth-store.ts";
import {
  profileCredentialsDir,
  profileCredentialsRoot,
  vmSecretsDir,
} from "./profile-credentials.ts";
import { createFileSecretStore, type StoredSecret } from "./secret-store.ts";

const MIGRATION_MARKER = ".migrated-from-vm";

async function listProfileIds(profilesDir: string): Promise<ProfileId[]> {
  try {
    const entries = await readdir(profilesDir, { withFileTypes: true });

    return entries.flatMap((entry) => {
      const id = profileIdSchema.safeParse(entry.name);

      return entry.isDirectory() && id.success ? [id.data] : [];
    });
  } catch (error) {
    if (isMissing(error)) {
      return [];
    }

    throw error;
  }
}

const OAUTH_CLIENT_KEY = /_CLIENT_(ID|SECRET)$/;

function staysVmWide(
  key: SecretKey,
  binding: SecretBinding,
  referencedClientKeys: ReadonlySet<SecretKey>,
): boolean {
  return (
    binding.kind === "llm" ||
    referencedClientKeys.has(key) ||
    (binding.kind === "daemon" && OAUTH_CLIENT_KEY.test(key))
  );
}

/**
 * Runs once per data dir. Copies every integration secret and OAuth login from the pre-profile
 * VM-wide stores into each existing profile, then deletes the VM-wide copies. LLM keys and OAuth
 * app client credentials stay VM-wide. Values a profile already has are left alone, so a rerun
 * after a crash is safe.
 */
export async function migrateVmCredentialsToProfiles({
  dataDir,
  profilesDir,
}: {
  dataDir: string;
  profilesDir: string;
}): Promise<void> {
  const marker = join(profileCredentialsRoot(dataDir), MIGRATION_MARKER);

  if (await pathExists(marker)) {
    return;
  }

  const vmSecrets = createFileSecretStore(vmSecretsDir(dataDir));
  const legacyOAuth = createOAuthFileStore(join(dataDir, "oauth"));
  const oauthEntries = await legacyOAuth.entries();
  const referencedClientKeys = new Set<SecretKey>([
    ...oauthProviders.flatMap((provider) => [
      provider.clientIdSecretKey,
      provider.clientSecretSecretKey,
    ]),
    ...oauthEntries.flatMap(({ value }) =>
      value.kind === "custom"
        ? [
            value.clientIdSecretKey,
            ...(value.clientSecretSecretKey !== undefined ? [value.clientSecretSecretKey] : []),
          ]
        : [],
    ),
  ]);
  const movedSecrets: Array<{ key: SecretKey; secret: StoredSecret }> = [];

  for (const { key, binding } of await vmSecrets.list()) {
    const secret = await vmSecrets.get(key);

    if (secret !== undefined && !staysVmWide(key, binding, referencedClientKeys)) {
      movedSecrets.push({ key, secret });
    }
  }

  const profileIds = await listProfileIds(profilesDir);

  if (profileIds.length === 0 && (movedSecrets.length > 0 || oauthEntries.length > 0)) {
    console.warn("no profiles yet; leaving VM-wide integration credentials in place");

    return;
  }

  for (const profileId of profileIds) {
    const profileDir = profileCredentialsDir(dataDir, profileId);
    const profileSecrets = createFileSecretStore(join(profileDir, "secrets"));
    const profileOAuth = createOAuthFileStore(join(profileDir, "oauth"));

    for (const { key, secret } of movedSecrets) {
      if (!(await profileSecrets.has(key))) {
        await profileSecrets.set(key, secret);
      }
    }

    for (const { key, value } of oauthEntries) {
      if ((await profileOAuth.read(key)) === undefined) {
        await profileOAuth.write(key, value);
      }
    }
  }

  for (const { key } of movedSecrets) {
    await vmSecrets.delete(key);
  }

  for (const { key } of oauthEntries) {
    await legacyOAuth.delete(key);
  }

  await mkdir(profileCredentialsRoot(dataDir), { recursive: true, mode: 0o700 });
  await writeFile(marker, "");

  if (movedSecrets.length > 0 || oauthEntries.length > 0) {
    console.warn(
      `moved ${movedSecrets.length} secret(s) and ${oauthEntries.length} OAuth login(s) into ${profileIds.length} profile(s)`,
    );
  }
}
