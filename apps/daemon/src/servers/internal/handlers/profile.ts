import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationsLayout,
  type ProfileIssue,
  type ProfileValidationHandlers,
} from "@tetherbox/core";
import { isMissing, pathExists } from "../../../file-store.ts";
import type { IntegrationRegistry } from "../../../profiles/integrations.ts";
import { loadProfile, type ProfileRegistry } from "../../../profiles/registry.ts";

async function findMisplacedProfileIntegrations(
  profileDir: string,
  integrationsDir: string,
): Promise<ProfileIssue[]> {
  const issues: ProfileIssue[] = [];
  const message = `Integrations belong in ${integrationsDir}, not the profile directory.`;

  for (const [subdir, markers] of [
    [
      integrationsLayout.modulesDir,
      [integrationsLayout.integrationManifest, integrationsLayout.moduleEntry],
    ],
    [integrationsLayout.skillsDir, [integrationsLayout.integrationManifest, "SKILL.md"]],
  ] as const) {
    const dir = join(profileDir, subdir);
    let entries;

    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) {
        continue;
      }

      throw error;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      const entryDir = join(dir, entry.name);
      const hasMarker = (
        await Promise.all(markers.map((marker) => pathExists(join(entryDir, marker))))
      ).some(Boolean);

      if (hasMarker) {
        issues.push({ file: entryDir, message });
      }
    }
  }

  const mcpDir = join(profileDir, integrationsLayout.mcpDir);

  try {
    for (const file of await readdir(mcpDir)) {
      if (file.endsWith(".json")) {
        issues.push({ file: join(mcpDir, file), message });
      }
    }
  } catch (error) {
    if (!isMissing(error)) {
      throw error;
    }
  }

  return issues;
}

export function createProfileValidationHandlers({
  integrations,
  registry,
}: {
  integrations: IntegrationRegistry;
  registry: ProfileRegistry;
}): ProfileValidationHandlers {
  return {
    async validate(run) {
      const profile = registry.get(run.profileId);

      if (profile === undefined) {
        return { ok: false, issues: [{ file: run.profileId, message: "profile is not loaded" }] };
      }

      const [load, misplaced, loadedIntegrations] = await Promise.all([
        loadProfile(profile.id, profile.dir),
        findMisplacedProfileIntegrations(profile.dir, integrations.dir),
        integrations.read(),
      ]);
      const issues = [...load.issues, ...misplaced, ...loadedIntegrations.issues];

      return issues.length === 0 ? { ok: true } : { ok: false, issues };
    },
  };
}
