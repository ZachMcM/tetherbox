import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  integrationKindDirs,
  integrationPath,
  profileLayout,
  type ProfileConfig,
} from "@tetherbox/core";
import { pathExists, writeFileAtomically } from "../file-store.ts";
import { profileConfigLock, writeProfileConfigFile } from "./files.ts";
import type { IntegrationCatalog } from "./integration-catalog.ts";
import { readProfileConfigFile, type LoadedProfile, type ProfileRegistry } from "./registry.ts";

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
      category: "integration",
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
      category: "integration",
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
  integrationId: string,
  config: ProfileConfig["integrationConfig"],
): SelfHostedModule | undefined {
  const module = SELF_HOSTABLE_MODULES[integrationId];
  const url = module !== undefined ? config[integrationId]?.[module.configKey] : undefined;

  if (module === undefined || url === undefined) {
    return undefined;
  }

  const host = URL.parse(url)?.hostname ?? "";

  return host === module.hostSuffix || host.endsWith(`.${module.hostSuffix}`) ? undefined : module;
}

async function keepAsProfileModule(
  profile: LoadedProfile,
  integrationId: string,
  module: SelfHostedModule,
): Promise<void> {
  const moduleDir = join(profile.dir, integrationKindDirs.module, integrationId);

  await writeFileAtomically(
    join(moduleDir, profileLayout.integrationManifest),
    `${JSON.stringify(module.manifest, null, 2)}\n`,
  );
  await profileConfigLock.withLock(profile.dir, async () => {
    const config = await readProfileConfigFile(profile.dir);

    await writeProfileConfigFile(profile.dir, {
      ...config,
      integrations: config.integrations.filter((id) => id !== integrationId),
    });
  });
}

/**
 * Replaces a profile's `modules/<id>` copy of a built-in that is an MCP-backed skill with the skill
 * and `mcp/<id>.json`. A copy configured for a self-hosted Sentry or Jira, which the hosted MCP
 * server cannot reach, stays as a module this profile owns.
 */
export async function replaceModuleStartersWithMcp({
  registry,
  catalog,
}: {
  registry: ProfileRegistry;
  catalog: IntegrationCatalog;
}): Promise<void> {
  for (const profile of registry.all()) {
    let changed = false;

    for (const integrationId of profile.config.integrations) {
      const integration = catalog.get(integrationId);

      if (integration?.source.kind !== "builtin" || integration.mcpServer === undefined) {
        continue;
      }

      const oldModule = join(profile.dir, integrationKindDirs.module, integration.id);

      if (
        !(await pathExists(oldModule)) ||
        (await pathExists(join(profile.dir, integrationPath(integration))))
      ) {
        continue;
      }

      const kept = selfHostedModule(integration.id, profile.config.integrationConfig);

      if (kept !== undefined) {
        await keepAsProfileModule(profile, integration.id, kept);
      } else {
        await rm(oldModule, { recursive: true, force: true });
        await catalog.copyInto({ profileId: profile.id, profileDir: profile.dir, integration });
      }

      changed = true;
    }

    if (changed) {
      await registry.reload(profile.id);
    }
  }
}
