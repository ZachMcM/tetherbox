import type {
  IntegrationConfig,
  IntegrationSecret,
  IntegrationSummary,
  OAuthPresetId,
} from "@tetherbox/core/app";
import { isIntegrationConfigValid, type IntegrationReadiness } from "./integration-readiness.ts";

export type IntegrationSetupStep =
  | { kind: "config" }
  | { kind: "secret"; secret: IntegrationSecret }
  | { kind: "oauth"; preset: OAuthPresetId }
  | { kind: "cli-install"; binary: string }
  | { kind: "cli-auth" };

export interface IntegrationSetupStepStatus {
  readonly step: IntegrationSetupStep;
  readonly done: boolean;
}

export type IntegrationSetupState =
  | { kind: "loading" }
  | {
      kind: "in-progress";
      steps: readonly IntegrationSetupStepStatus[];
      current: IntegrationSetupStep;
    }
  | { kind: "ready"; steps: readonly IntegrationSetupStepStatus[] };

export function setupStepKey(step: IntegrationSetupStep): string {
  return step.kind === "secret" ? `secret:${step.secret.key}` : step.kind;
}

export function getIntegrationSetupState({
  integration,
  added,
  readiness,
  integrationConfig,
}: {
  integration: IntegrationSummary;
  added: boolean;
  readiness: IntegrationReadiness | undefined;
  integrationConfig: IntegrationConfig;
}): IntegrationSetupState {
  if (readiness === undefined || !readiness.isStatusLoaded) {
    return { kind: "loading" };
  }

  const missingSecretKeys = new Set(readiness.missingSecrets.map((secret) => secret.key));
  const steps: IntegrationSetupStepStatus[] = [];

  if (!added || integration.configFields.length > 0) {
    steps.push({
      step: { kind: "config" },
      done: added && isIntegrationConfigValid(integration, integrationConfig),
    });
  }

  for (const secret of integration.secrets) {
    steps.push({ step: { kind: "secret", secret }, done: !missingSecretKeys.has(secret.key) });
  }

  if (integration.oauthPreset !== undefined) {
    steps.push({
      step: { kind: "oauth", preset: integration.oauthPreset },
      done: readiness.missingOAuthPreset === undefined,
    });
  }

  if (integration.cli !== undefined) {
    steps.push({
      step: { kind: "cli-install", binary: integration.cli.binary },
      done: added && !readiness.needsBinaryInstall && readiness.cliEntry?.status.kind !== "error",
    });

    if (integration.cli.hasAuth) {
      steps.push({ step: { kind: "cli-auth" }, done: added && !readiness.needsCliAuth });
    }
  }

  const current = steps.find((entry) => !entry.done)?.step;

  return current === undefined ? { kind: "ready", steps } : { kind: "in-progress", steps, current };
}
