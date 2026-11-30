import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationKindDirs,
  integrationKindSchema,
  integrationPath,
  mcpServerPath,
  profileConfigSchema,
  profileLayout,
  type Integration,
  type IntegrationConfig,
  type McpStarter,
} from "@tetherbox/core";
import { getStarter } from "@tetherbox/starters";
import { z } from "zod";
import {
  isMissing,
  jsonFileContent,
  pathExists,
  readJson,
  writeFileAtomically,
} from "../file-store.ts";
import { writeMcpServerFile, writeProfileConfigFile } from "./files.ts";
import { manifestOf } from "./starters.ts";

const legacyProfileConfigSchema = z.object({ integrations: z.array(z.string()) });
const jsonObjectSchema = z.record(z.string(), z.unknown());
const RETIRED_MANIFEST_KEYS: readonly string[] = ["category", "mcpServer"];

interface SelfHostedModule {
  readonly configKey: string;
  readonly hostSuffix: string;
  readonly manifest: Readonly<Record<string, unknown>>;
}

const SELF_HOSTABLE_MODULES: Readonly<Record<string, SelfHostedModule>> = {
  sentry: {
    configKey: "apiBaseUrl",
    hostSuffix: "sentry.io",
    manifest: {
      name: "Sentry (self-hosted)",
      configFields: [
        {
          key: "apiBaseUrl",
          kind: "url",
          prompt: "Sentry base URL",
          placeholder: "https://sentry.example.com",
        },
        {
          key: "orgSlug",
          kind: "string",
          prompt: "Sentry organization slug",
          placeholder: "my-org",
        },
      ],
      connectionCheck: { kind: "http", urlField: "apiBaseUrl" },
      secrets: [
        {
          kind: "prompt-domain",
          key: "SENTRY_AUTH_TOKEN",
          inject: { kind: "bearer" },
          domainPrompt: "Hostname for your Sentry instance",
          domainPlaceholder: "sentry.example.com",
          fromConfigUrl: { integrationId: "sentry", key: "apiBaseUrl" },
        },
      ],
    },
  },
  jira: {
    configKey: "siteUrl",
    hostSuffix: "atlassian.net",
    manifest: {
      name: "Jira (self-hosted)",
      configFields: [
        {
          key: "siteUrl",
          kind: "url",
          prompt: "Jira site URL",
          placeholder: "https://jira.example.com",
        },
      ],
      connectionCheck: { kind: "http", urlField: "siteUrl" },
      secrets: [
        {
          kind: "prompt-domain",
          key: "JIRA_AUTH",
          inject: { kind: "header", name: "Authorization" },
          domainPrompt: "Hostname for your Jira site",
          domainPlaceholder: "jira.example.com",
          fromConfigUrl: { integrationId: "jira", key: "siteUrl" },
        },
      ],
      setupNote:
        "Store `JIRA_AUTH` as the full Authorization header value, such as `Bearer <token>` for Data Center.",
    },
  },
};

function selfHostedModule(
  starterId: string,
  config: IntegrationConfig,
): SelfHostedModule | undefined {
  const module = SELF_HOSTABLE_MODULES[starterId];
  const url = module !== undefined ? config[starterId]?.[module.configKey] : undefined;

  if (module === undefined || url === undefined) {
    return undefined;
  }

  const host = URL.parse(url)?.hostname ?? "";

  return host === module.hostSuffix || host.endsWith(`.${module.hostSuffix}`) ? undefined : module;
}

async function writeStarterManifest(profileDir: string, starter: Integration): Promise<void> {
  const dir = join(profileDir, integrationPath(starter));
  const manifest = join(dir, profileLayout.integrationManifest);

  if ((await pathExists(dir)) && !(await pathExists(manifest))) {
    await writeFileAtomically(manifest, manifestOf(starter));
  }
}

async function moveToMcpStarter(
  profileDir: string,
  starter: McpStarter,
  config: IntegrationConfig,
): Promise<void> {
  const oldModule = join(profileDir, integrationKindDirs.module, starter.id);
  const kept = (await pathExists(oldModule)) ? selfHostedModule(starter.id, config) : undefined;

  if (kept !== undefined) {
    await writeFileAtomically(
      join(oldModule, profileLayout.integrationManifest),
      jsonFileContent(kept.manifest),
    );

    return;
  }

  await rm(oldModule, { recursive: true, force: true });
  await rm(join(profileDir, integrationKindDirs.skill, starter.id), {
    recursive: true,
    force: true,
  });

  if (!(await pathExists(join(profileDir, mcpServerPath(starter.id))))) {
    await writeMcpServerFile(profileDir, starter.id, starter.server);
  }
}

async function dropRetiredManifestKeys(profileDir: string): Promise<void> {
  for (const kind of integrationKindSchema.options) {
    let names: string[];

    try {
      names = await readdir(join(profileDir, integrationKindDirs[kind]));
    } catch (error) {
      if (isMissing(error)) {
        continue;
      }

      throw error;
    }

    for (const name of names) {
      const path = join(
        profileDir,
        integrationKindDirs[kind],
        name,
        profileLayout.integrationManifest,
      );
      const manifest = jsonObjectSchema.safeParse(await readJson(path).catch(() => undefined));

      if (manifest.success && RETIRED_MANIFEST_KEYS.some((key) => key in manifest.data)) {
        const rest = Object.fromEntries(
          Object.entries(manifest.data).filter(([key]) => !RETIRED_MANIFEST_KEYS.includes(key)),
        );

        await writeFileAtomically(path, jsonFileContent(rest));
      }
    }
  }
}

async function migrateProfile(profileDir: string): Promise<void> {
  const raw = await readJson(join(profileDir, profileLayout.config)).catch(() => undefined);
  const legacy = legacyProfileConfigSchema.safeParse(raw);
  const config = profileConfigSchema.safeParse(raw);

  if (legacy.success && config.success) {
    const { integrationConfig } = config.data;

    for (const starterId of legacy.data.integrations) {
      const starter = getStarter(starterId);

      if (starter?.kind === "mcp") {
        await moveToMcpStarter(profileDir, starter, integrationConfig);
      } else if (starter !== undefined) {
        await writeStarterManifest(profileDir, starter);
      }
    }

    await writeProfileConfigFile(profileDir, { integrationConfig });
  }

  await dropRetiredManifestKeys(profileDir);
}

/**
 * Profiles that list enabled built-ins in `profile.json` get those copies made self-describing:
 * each gets the starter's `integration.json`, Linear, Notion, Sentry, and Jira become bare
 * `mcp/<id>.json` servers (a self-hosted Sentry or Jira module stays a module), and the list is
 * dropped. Manifest keys the schema no longer accepts are removed. Runs before profiles load, and a
 * profile that fails to migrate is reported and left as it is.
 */
export async function migrateProfilesToStarters(profilesDir: string): Promise<void> {
  let entries;

  try {
    entries = await readdir(profilesDir, { withFileTypes: true });
  } catch (error) {
    if (isMissing(error)) {
      return;
    }

    throw error;
  }

  for (const entry of entries.filter((dirent) => dirent.isDirectory())) {
    await migrateProfile(join(profilesDir, entry.name)).catch((error: unknown) => {
      console.warn(`could not migrate profile ${entry.name} to starters`, error);
    });
  }
}
