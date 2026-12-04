import {
  integrationKey,
  integrationPath,
  mcpServerPath,
  starterRef,
  type InstalledIntegration,
  type IntegrationConfig,
  type IntegrationRef,
  type IntegrationsResponse,
  type ProfileIssue,
  type StarterSummary,
} from "@tetherbox/core/app";

export type SetupCardResolution =
  | { kind: "installed"; entry: InstalledIntegration; config: IntegrationConfig; name: string }
  | { kind: "loading"; name: string }
  | { kind: "error"; name: string; message: string }
  | { kind: "install-starter"; name: string; starter: StarterSummary }
  | { kind: "manifest-issue"; name: string; message: string }
  | { kind: "missing"; name: string };

export interface ResolveSetupCardStateInput {
  ref: IntegrationRef;
  integrationsData: IntegrationsResponse | undefined;
  integrationsPending: boolean;
  integrationsFetching: boolean;
  integrationsError: Error | null;
  starters: readonly StarterSummary[];
  startersPending: boolean;
  toolStatus: "running" | "done" | "error";
  turnRunning: boolean;
}

function installedRef(entry: InstalledIntegration): IntegrationRef {
  return entry.kind === "mcp" ? entry : entry.integration;
}

function normalizePath(file: string): string {
  return file.replaceAll("\\", "/");
}

function issueMatchesRef(issue: ProfileIssue, ref: IntegrationRef): boolean {
  const file = normalizePath(issue.file);

  if (ref.kind === "mcp") {
    const suffix = mcpServerPath(ref.name);

    return file === suffix || file.endsWith(`/${suffix}`);
  }

  const dir = integrationPath(ref);

  return (
    file === dir ||
    file.startsWith(`${dir}/`) ||
    file.endsWith(`/${dir}`) ||
    file.includes(`/${dir}/`)
  );
}

function resolveDisplayName({
  ref,
  entry,
  starter,
}: {
  ref: IntegrationRef;
  entry: InstalledIntegration | undefined;
  starter: StarterSummary | undefined;
}): string {
  const id = ref.kind === "mcp" ? ref.name : ref.id;

  if (entry === undefined) {
    return starter?.name ?? id;
  }

  if (entry.kind === "mcp") {
    return starter?.kind === "mcp" ? starter.name : entry.name;
  }

  return entry.integration.name;
}

export function resolveSetupCardState({
  ref,
  integrationsData,
  integrationsPending,
  integrationsFetching,
  integrationsError,
  starters,
  startersPending,
  toolStatus,
  turnRunning,
}: ResolveSetupCardStateInput): SetupCardResolution {
  const targetKey = integrationKey(ref);
  const entry = (integrationsData?.integrations ?? []).find(
    (item) => integrationKey(installedRef(item)) === targetKey,
  );
  const starter = starters.find((item) => integrationKey(starterRef(item)) === targetKey);
  const name = resolveDisplayName({ ref, entry, starter });

  if (entry !== undefined && integrationsData !== undefined) {
    return { kind: "installed", entry, config: integrationsData.config, name };
  }

  if (integrationsPending || toolStatus === "running" || turnRunning || integrationsFetching) {
    return { kind: "loading", name };
  }

  if (integrationsError !== null) {
    return { kind: "error", name, message: integrationsError.message };
  }

  if (startersPending) {
    return { kind: "loading", name };
  }

  if (starter !== undefined) {
    return { kind: "install-starter", name, starter };
  }

  const matchingIssues = (integrationsData?.issues ?? []).filter((issue) =>
    issueMatchesRef(issue, ref),
  );

  if (matchingIssues.length > 0) {
    return {
      kind: "manifest-issue",
      name,
      message: matchingIssues.map((issue) => issue.message).join("; "),
    };
  }

  return { kind: "missing", name };
}
