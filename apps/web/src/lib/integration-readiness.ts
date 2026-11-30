import {
  MCP_STARTER_URL_KEY,
  parseIntegrationConfig,
  resolveMcpStarterServer,
  type McpStarter,
  type OAuthPresetId,
  type OAuthStatusEntry,
  type SecretListEntry,
  type IntegrationCliStatusEntry,
  type IntegrationConfig,
  type IntegrationSecret,
  type IntegrationSummary,
  type StarterSummary,
  type CliInstallJobState,
} from "@tetherbox/core/app";

export type IntegrationGroup = "cli" | "module" | "skill";

export const INTEGRATION_GROUPS: readonly {
  group: IntegrationGroup;
  label: string;
  empty: string;
}[] = [
  { group: "cli", label: "CLIs", empty: "No CLIs yet" },
  {
    group: "module",
    label: "Modules",
    empty: "No modules yet. Ask the agent to write one for an API.",
  },
  {
    group: "skill",
    label: "Skills",
    empty: "No skills yet. Ask the agent to save a workflow as one.",
  },
];

export function integrationGroup(
  integration: Pick<IntegrationSummary, "kind" | "cli">,
): IntegrationGroup {
  if (integration.cli !== undefined) {
    return "cli";
  }

  return integration.kind;
}

/** Skills and modules may share an id, so the kind is part of the key. */
export function integrationKey(integration: Pick<IntegrationSummary, "kind" | "id">): string {
  return `${integration.kind}/${integration.id}`;
}

const KIND_LABELS: Readonly<Record<IntegrationGroup, string>> = {
  cli: "CLI",
  module: "Module",
  skill: "Skill",
};

export function integrationKindLabel(
  integration: Pick<IntegrationSummary, "kind" | "cli">,
): string {
  return KIND_LABELS[integrationGroup(integration)];
}

export type StarterGroup = IntegrationGroup | "mcp";

export function starterGroup(starter: StarterSummary): StarterGroup {
  return starter.kind === "mcp" ? "mcp" : integrationGroup(starter);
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
  const oauthLoaded = integration.oauthPreset === undefined || input.oauthLogins !== undefined;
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
    integration.cli !== undefined;
  const isVmReady =
    isStatusLoaded &&
    missingSecrets.length === 0 &&
    missingOAuthPreset === undefined &&
    !needsBinaryInstall &&
    !needsCliAuth &&
    cliEntry?.status.kind !== "error";

  return {
    missingSecrets,
    missingOAuthPreset,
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
  readinessByKey: ReadonlyMap<string, IntegrationReadiness>,
  installRunner: { readonly jobs: Readonly<Record<string, CliInstallJobState>> },
): IntegrationCliStatusEntry[] {
  return integrations.flatMap((integration) => {
    const entry = readinessByKey.get(integrationKey(integration))?.cliEntry;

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

function validateMcpStarterUrl(
  starter: McpStarter,
  draftConfig: IntegrationConfig,
):
  | { ok: true; values: Record<string, string> | undefined }
  | { ok: false; errors: Record<string, string> } {
  if (starter.url.kind === "fixed") {
    return { ok: true, values: undefined };
  }

  const resolved = resolveMcpStarterServer(starter, draftConfig[starter.id] ?? {});

  if (resolved.ok) {
    return { ok: true, values: { [MCP_STARTER_URL_KEY]: resolved.server.url } };
  }

  return {
    ok: false,
    errors: Object.fromEntries(
      Object.entries(resolved.errors).map(([fieldKey, message]) => [
        integrationFieldKey(starter.id, fieldKey),
        message,
      ]),
    ),
  };
}

export function validateSelectedStarterConfig(
  starters: readonly StarterSummary[],
  selectedIds: readonly string[],
  draftConfig: IntegrationConfig,
): { ok: true; config: IntegrationConfig } | { ok: false; errors: Record<string, string> } {
  const selectedSet = new Set(selectedIds);
  const errors: Record<string, string> = {};
  const cleaned: Record<string, Record<string, string>> = {};

  for (const starter of starters) {
    if (!selectedSet.has(starter.id)) {
      continue;
    }

    const validation =
      starter.kind === "mcp"
        ? validateMcpStarterUrl(starter, draftConfig)
        : validateIntegrationFields(starter, draftConfig);

    if (!validation.ok) {
      Object.assign(errors, validation.errors);
      continue;
    }

    if (validation.values !== undefined) {
      cleaned[starter.id] = validation.values;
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
  readinessByKey: ReadonlyMap<string, IntegrationReadiness>,
): number {
  let count = 0;

  for (const integration of integrations) {
    const readiness = readinessByKey.get(integrationKey(integration));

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

    if (readiness.missingOAuthPreset !== undefined) {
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

  return `Adds ${parts.join(" and ")} to this profile.`;
}
