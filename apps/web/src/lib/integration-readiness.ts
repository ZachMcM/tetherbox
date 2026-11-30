import {
  entryNameSchema,
  parseIntegrationConfig,
  type OAuthPresetId,
  type OAuthStatusEntry,
  type SecretListEntry,
  type IntegrationCategory,
  type IntegrationCliStatusEntry,
  type IntegrationConfig,
  type IntegrationSecret,
  type IntegrationSummary,
  type CliInstallJobState,
} from "@tetherbox/core/app";
import { findMcpLogin } from "./auth-status.ts";

export const INTEGRATION_CATEGORY_ORDER: readonly {
  category: IntegrationCategory;
  label: string;
}[] = [
  { category: "integration", label: "Integrations" },
  { category: "harness", label: "Coding harnesses" },
  { category: "cli", label: "CLIs" },
  { category: "skill", label: "Skills" },
];

export function integrationKindLabel(integration: IntegrationSummary): string {
  if (integration.kind === "module") {
    return "Module";
  }

  return integration.cli !== undefined ? "Skill + CLI" : "Skill";
}

export function integrationFieldKey(integrationId: string, fieldKey: string): string {
  return `${integrationId}.${fieldKey}`;
}

export interface IntegrationReadinessInput {
  readonly secrets: readonly SecretListEntry[] | undefined;
  readonly oauthLogins: readonly OAuthStatusEntry[] | undefined;
  readonly cliStatuses: readonly IntegrationCliStatusEntry[] | undefined;
}

export interface IntegrationReadiness {
  readonly missingSecrets: readonly IntegrationSecret[];
  readonly missingOAuthPreset: OAuthPresetId | undefined;
  readonly missingMcpLogin: boolean;
  readonly cliEntry: IntegrationCliStatusEntry | undefined;
  readonly needsBinaryInstall: boolean;
  readonly needsCliAuth: boolean;
  readonly hasUnverifiedCliAuth: boolean;
  readonly hasVmRequirements: boolean;
  readonly isStatusLoaded: boolean;
  readonly isVmReady: boolean;
}

export function getIntegrationReadiness(
  integration: IntegrationSummary,
  input: IntegrationReadinessInput,
): IntegrationReadiness {
  const secretsLoaded = integration.secrets.length === 0 || input.secrets !== undefined;
  const oauthLoaded =
    (integration.oauthPreset === undefined && integration.mcpServer === undefined) ||
    input.oauthLogins !== undefined;
  const cliLoaded = integration.cli === undefined || input.cliStatuses !== undefined;
  const isStatusLoaded = secretsLoaded && oauthLoaded && cliLoaded;

  const storedSecretKeys = new Set(input.secrets?.map((entry) => entry.key));
  const connectedPresets = new Set(
    input.oauthLogins?.flatMap((entry) => (entry.kind === "preset" ? [entry.preset] : [])),
  );
  const missingSecrets =
    input.secrets === undefined
      ? []
      : integration.secrets.filter((secret) => !storedSecretKeys.has(secret.key));
  const missingOAuthPreset =
    input.oauthLogins !== undefined &&
    integration.oauthPreset !== undefined &&
    !connectedPresets.has(integration.oauthPreset)
      ? integration.oauthPreset
      : undefined;
  const mcpName = entryNameSchema.safeParse(integration.id);
  const missingMcpLogin =
    input.oauthLogins !== undefined &&
    integration.mcpServer !== undefined &&
    mcpName.success &&
    findMcpLogin(input.oauthLogins, mcpName.data) === undefined;
  const cliEntry = input.cliStatuses?.find((entry) => entry.integrationId === integration.id);
  const needsBinaryInstall = cliEntry?.status.kind === "missing";
  const needsCliAuth =
    integration.cli?.hasAuth === true &&
    cliEntry !== undefined &&
    (cliEntry.status.kind === "missing" ||
      (cliEntry.status.kind === "installed" && cliEntry.status.auth === "unauthenticated"));
  const hasUnverifiedCliAuth =
    integration.cli?.hasAuth === true &&
    cliEntry?.status.kind === "installed" &&
    cliEntry.status.auth === "unknown";
  const hasVmRequirements =
    integration.secrets.length > 0 ||
    integration.oauthPreset !== undefined ||
    integration.mcpServer !== undefined ||
    integration.cli !== undefined;
  const isVmReady =
    isStatusLoaded &&
    missingSecrets.length === 0 &&
    missingOAuthPreset === undefined &&
    !missingMcpLogin &&
    !needsBinaryInstall &&
    !needsCliAuth &&
    cliEntry?.status.kind !== "error";

  return {
    missingSecrets,
    missingOAuthPreset,
    missingMcpLogin,
    cliEntry,
    needsBinaryInstall,
    needsCliAuth,
    hasUnverifiedCliAuth,
    hasVmRequirements,
    isStatusLoaded,
    isVmReady,
  };
}

export function selectInstallEntries(
  integrations: readonly IntegrationSummary[],
  readinessById: ReadonlyMap<string, IntegrationReadiness>,
  installRunner: { readonly jobs: Readonly<Record<string, CliInstallJobState>> },
): IntegrationCliStatusEntry[] {
  return integrations.flatMap((integration) => {
    const entry = readinessById.get(integration.catalogId)?.cliEntry;

    if (entry === undefined) {
      return [];
    }

    const job = installRunner.jobs[integration.id];

    return entry.status.kind === "missing" || job !== undefined ? [entry] : [];
  });
}

export function isIntegrationConfigValid(
  integration: IntegrationSummary,
  draftConfig: IntegrationConfig,
): boolean {
  return parseIntegrationConfig(integration, draftConfig[integration.id] ?? {}).ok;
}

export function validateIntegrationFields(
  integration: IntegrationSummary,
  draftConfig: IntegrationConfig,
):
  | { ok: true; values: Record<string, string> | undefined }
  | { ok: false; errors: Record<string, string> } {
  if (integration.configFields.length === 0) {
    return { ok: true, values: undefined };
  }

  const parsed = parseIntegrationConfig(integration, draftConfig[integration.id] ?? {});

  if (parsed.ok) {
    return parsed;
  }

  return {
    ok: false,
    errors: Object.fromEntries(
      Object.entries(parsed.errors).map(([fieldKey, message]) => [
        integrationFieldKey(integration.id, fieldKey),
        message,
      ]),
    ),
  };
}

export function validateSelectedIntegrationConfig(
  integrations: readonly IntegrationSummary[],
  selectedIds: readonly string[],
  draftConfig: IntegrationConfig,
): { ok: true; config: IntegrationConfig } | { ok: false; errors: Record<string, string> } {
  const selectedSet = new Set(selectedIds);
  const errors: Record<string, string> = {};
  const cleaned: Record<string, Record<string, string>> = {};

  for (const integration of integrations) {
    if (!selectedSet.has(integration.catalogId)) {
      continue;
    }

    const validation = validateIntegrationFields(integration, draftConfig);

    if (!validation.ok) {
      Object.assign(errors, validation.errors);
      continue;
    }

    if (validation.values !== undefined) {
      cleaned[integration.id] = validation.values;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, config: cleaned };
}

export function integrationNeedsSetupStep(
  integration: IntegrationSummary,
  readiness: IntegrationReadiness,
): boolean {
  return (
    !readiness.isVmReady ||
    integration.configFields.length > 0 ||
    readiness.hasUnverifiedCliAuth ||
    integration.setupNote !== undefined
  );
}

export function countIncompleteVmItems(
  integrations: readonly IntegrationSummary[],
  readinessById: ReadonlyMap<string, IntegrationReadiness>,
): number {
  let count = 0;

  for (const integration of integrations) {
    const readiness = readinessById.get(integration.catalogId);

    if (readiness === undefined) {
      continue;
    }

    if (
      (readiness.needsBinaryInstall && readiness.cliEntry?.hasInstall === false) ||
      readiness.cliEntry?.status.kind === "error"
    ) {
      count += 1;
    }

    if (readiness.needsCliAuth) {
      count += 1;
    }

    count += readiness.missingSecrets.length;

    if (readiness.missingOAuthPreset !== undefined || readiness.missingMcpLogin) {
      count += 1;
    }
  }

  return count;
}

export function describeIntegrationAdditions(
  integrations: readonly IntegrationSummary[],
): string | null {
  if (integrations.length === 0) {
    return null;
  }

  let modules = 0;
  let skills = 0;

  for (const integration of integrations) {
    if (integration.kind === "module") {
      modules += 1;
    } else {
      skills += 1;
    }
  }

  const parts: string[] = [];

  if (modules > 0) {
    parts.push(`${modules} ${modules === 1 ? "module" : "modules"}`);
  }

  if (skills > 0) {
    parts.push(`${skills} ${skills === 1 ? "skill" : "skills"}`);
  }

  return `Copies ${parts.join(" and ")} into this profile.`;
}
