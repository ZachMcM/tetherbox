import {
  integrationPath,
  mcpServerPath,
  mcpStarterConfigFields,
  RpcError,
  type RunStarterHandlers,
  type Starter,
  type StarterSetup,
} from "@tetherbox/core";
import type { CliInstallJobs } from "../../../clis/install-jobs.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import type { Starters } from "../../../profiles/starters.ts";
import { requireProfile } from "../../app/handlers/require-profile.ts";

function setupFor(starter: Starter, cliInstalls: CliInstallJobs): StarterSetup {
  if (starter.kind === "mcp") {
    return { kind: "mcp", server: starter.id, setupNote: starter.setupNote ?? null };
  }

  return {
    kind: "integration",
    secrets: starter.secrets,
    oauthPreset: starter.oauthPreset ?? null,
    cli:
      starter.cli === undefined
        ? null
        : {
            install: starter.cli.install !== undefined,
            installing: cliInstalls.latest(starter.id)?.status === "running",
            login: starter.cli.auth !== undefined,
          },
    setupNote: starter.setupNote ?? null,
  };
}

export function createRunStarterHandlers({
  registry,
  starters,
  cliInstalls,
}: {
  registry: ProfileRegistry;
  starters: Starters;
  cliInstalls: CliInstallJobs;
}): RunStarterHandlers {
  return {
    async add(run, { starterId, config }) {
      const outcome = await starters.add({
        profileDir: requireProfile(registry, run.profileId).dir,
        starterId,
        config,
      });

      if (!outcome.ok) {
        return {
          status: "needs_config",
          fields: (outcome.starter.kind === "mcp"
            ? mcpStarterConfigFields(outcome.starter)
            : outcome.starter.configFields
          ).flatMap((field) => {
            const error = outcome.errors[field.key];

            return error === undefined
              ? []
              : [{ key: field.key, prompt: field.prompt, placeholder: field.placeholder, error }];
          }),
        };
      }

      const load = await registry.reload(run.profileId);

      if (load.kind === "invalid") {
        throw new RpcError(400, load.issues.map((issue) => issue.message).join("; "));
      }

      const { starter } = outcome;

      return {
        status: "added",
        name: starter.name,
        path: starter.kind === "mcp" ? mcpServerPath(starter.id) : integrationPath(starter),
        setup: setupFor(starter, cliInstalls),
      };
    },
  };
}
