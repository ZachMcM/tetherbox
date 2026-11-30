import {
  integrationPath,
  RpcError,
  webhookPath,
  type IntegrationSetup,
  type ProfileId,
  type RunIntegrationHandlers,
} from "@tetherbox/core";
import type { CliInstallJobs } from "../../../clis/install-jobs.ts";
import type {
  CatalogIntegration,
  IntegrationCatalog,
} from "../../../profiles/integration-catalog.ts";
import { updateProfileOnDisk } from "../../../profiles/files.ts";
import { catalogJobs, copyJob, hasJob } from "../../../profiles/job-copy.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "../../app/handlers/require-profile.ts";

function setupFor({
  integration,
  cliInstalls,
}: {
  integration: CatalogIntegration;
  cliInstalls: CliInstallJobs;
}): IntegrationSetup {
  return {
    secrets: integration.secrets,
    oauthPreset: integration.oauthPreset ?? null,
    mcpServer: integration.mcpServer !== undefined ? integration.id : null,
    cli:
      integration.cli === undefined
        ? null
        : {
            install: integration.cli.install !== undefined,
            installing: cliInstalls.latest(integration.id)?.status === "running",
            login: integration.cli.auth !== undefined,
          },
    setupNote: integration.setupNote ?? null,
  };
}

export function createRunIntegrationHandlers({
  profilesDir,
  registry,
  catalog,
  cliInstalls,
}: {
  profilesDir: string;
  registry: ProfileRegistry;
  catalog: IntegrationCatalog;
  cliInstalls: CliInstallJobs;
}): RunIntegrationHandlers {
  const reloadRunProfile = async (profileId: ProfileId) => {
    const load = await registry.reload(profileId);

    if (load.kind === "invalid") {
      throw new RpcError(400, load.issues.map((issue) => issue.message).join("; "));
    }
  };

  return {
    list(run) {
      const profile = requireProfile(registry, run.profileId);
      const agentSource = (profileId: ProfileId) => ({
        kind: "agent" as const,
        profileName: catalog.profileName(profileId),
      });

      return [
        ...catalog.all().map((integration) => ({
          id: integration.catalogId,
          name: integration.name,
          kind: integration.kind,
          source:
            integration.source.kind === "builtin"
              ? { kind: "builtin" as const }
              : agentSource(integration.source.profileId),
          inThisProfile: catalog.has(profile, integration),
        })),
        ...catalogJobs(registry).map((job) => ({
          id: job.catalogId,
          name: job.name,
          kind: job.kind,
          source: agentSource(job.profileId),
          inThisProfile: hasJob(profile, job),
        })),
      ];
    },
    async copy(run, { integrationId }) {
      const target = requireProfile(registry, run.profileId);
      const job = catalogJobs(registry).find((entry) => entry.catalogId === integrationId);

      if (job !== undefined) {
        const path = await copyJob({ job, target });

        await reloadRunProfile(run.profileId);

        return job.kind === "cron"
          ? { kind: job.kind, name: job.name, path }
          : { kind: job.kind, name: job.name, path, url: webhookPath(run.profileId, job.name) };
      }

      const integration = await catalog.copyIntegration({ target, integrationId });

      await reloadRunProfile(run.profileId);

      return { kind: integration.kind, name: integration.name, path: integrationPath(integration) };
    },
    async enable(run, { integrationId, config }) {
      const result = await catalog.enableBuiltin({
        target: requireProfile(registry, run.profileId),
        integrationId,
        config,
      });

      if (!result.ok) {
        return {
          status: "needs_config",
          fields: result.integration.configFields.flatMap((field) => {
            const error = result.errors[field.key];

            return error === undefined
              ? []
              : [{ key: field.key, prompt: field.prompt, placeholder: field.placeholder, error }];
          }),
        };
      }

      await reloadRunProfile(run.profileId);

      return {
        status: "enabled",
        name: result.integration.name,
        path: integrationPath(result.integration),
        setup: setupFor({ integration: result.integration, cliInstalls }),
      };
    },
    async disable(run, { integrationId }) {
      const profile = requireProfile(registry, run.profileId);
      const integration = catalog.findOwned(profile, integrationId);

      if (integration === undefined) {
        throw new RpcError(404, `"${integrationId}" is not in this profile`);
      }

      await updateProfileOnDisk({
        profilesDir,
        catalog,
        id: run.profileId,
        input: { kind: "remove", integrationId: integration.catalogId },
      });
      await reloadRunProfile(run.profileId);

      return { kind: integration.kind, name: integration.name, path: integrationPath(integration) };
    },
  };
}
