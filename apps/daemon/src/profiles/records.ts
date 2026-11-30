import { access } from "node:fs/promises";
import { join } from "node:path";
import { profileIdSchema } from "@tetherbox/core";
import type { IntegrationCopyTable } from "../db/integration-copies.ts";
import type { ProfileTable } from "../db/profiles.ts";
import { deleteProfileCredentials } from "../credentials/profile-credentials.ts";
import { isMissing } from "../file-store.ts";
import type { ProfileRegistry } from "./registry.ts";

async function dirExists(path: string): Promise<boolean> {
  try {
    await access(path);

    return true;
  } catch (error) {
    if (isMissing(error)) {
      return false;
    }

    throw error;
  }
}

export async function reconcileProfileRecords({
  dataDir,
  profilesDir,
  registry,
  table,
  integrationCopies,
}: {
  dataDir: string;
  profilesDir: string;
  registry: ProfileRegistry;
  table: ProfileTable;
  integrationCopies: IntegrationCopyTable;
}): Promise<void> {
  for (const profile of registry.all()) {
    if (table.find(profile.id) === undefined) {
      table.upsert(profile.id, {});
    }
  }

  for (const id of table.ids()) {
    if (!(await dirExists(join(profilesDir, id)))) {
      table.delete(id);
      integrationCopies.deleteProfile(id);
      const profileId = profileIdSchema.safeParse(id);

      if (profileId.success) {
        await deleteProfileCredentials(dataDir, profileId.data);
      }
    }
  }
}
