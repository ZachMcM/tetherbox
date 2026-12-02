import {
  parseIntegrationConfig,
  type OAuthStatusEntry,
  type SecretListEntry,
  type IntegrationCliStatusEntry,
  type IntegrationConfig,
  type IntegrationSecret,
  type IntegrationSummary,
  type StarterSummary,
} from "@tetherbox/core/app";

export type IntegrationGroup = "cli" | "module" | "skill";

export const INTEGRATION_GROUPS: readonly { group: IntegrationGroup; label: string }[] = [
  { group: "cli", label: "CLIs" },
  { group: "module", label: "Modules" },
  { group: "skill", label: "Skills" },
];

function integrationGroup(integration: Pick<IntegrationSummary, "kind" | "cli">): IntegrationGroup {
  if (integration.cli !== undefined) {
    return "cli";
  }

  return integration.kind;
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
  readonly cliEntry: IntegrationCliStatusEntry | undefined;
  readonly needsBinaryInstall: boolean;
  readonly needsCliAuth: boolean;
  readonly isStatusLoaded: boolean;
}

export function getIntegrationReadiness(
  integration: IntegrationSummary,
  input: IntegrationReadinessInput,
): IntegrationReadiness {
  const { secrets, oauthLogins } = input;
  const usesOAuth = integration.secrets.some((secret) => secret.kind === "oauth");
  const usesStored = integration.secrets.some((secret) => secret.kind !== "oauth");
  const secretsLoaded =
    (!usesStored || secrets !== undefined) && (!usesOAuth || oauthLogins !== undefined);
  const cliLoaded = integration.cli === undefined || input.cliStatuses !== undefined;
  const isStatusLoaded = secretsLoaded && cliLoaded;

  const storedSecretKeys = new Set(secrets?.map((entry) => entry.key));
  const connectedKeys = new Set(
    oauthLogins?.flatMap((login) => (login.kind === "custom" ? [login.secretKey] : [])),
  );
  const missingSecrets = secretsLoaded
    ? integration.secrets.filter(
        (secret) => !(secret.kind === "oauth" ? connectedKeys : storedSecretKeys).has(secret.key),
      )
    : [];
  const cliEntry = input.cliStatuses?.find((entry) => entry.integrationId === integration.id);
  const needsBinaryInstall = cliEntry?.status.kind === "missing";
  const needsCliAuth =
    integration.cli?.hasAuth === true &&
    cliEntry !== undefined &&
    (cliEntry.status.kind === "missing" ||
      (cliEntry.status.kind === "installed" && cliEntry.status.auth === "unauthenticated"));

  return {
    missingSecrets,
    cliEntry,
    needsBinaryInstall,
    needsCliAuth,
    isStatusLoaded,
  };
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
