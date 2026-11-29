import { access } from "node:fs/promises";
import { join } from "node:path";
import type { IntegrationCopyTable } from "../db/integration-copies.ts";
import type { ProfileTable } from "../db/profiles.ts";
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
  profilesDir,
  registry,
  table,
  integrationCopies,
}: {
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
    }
  }
}
