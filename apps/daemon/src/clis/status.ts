import type {
  IntegrationCli,
  IntegrationCliStatus,
  IntegrationCliStatusEntry,
  ProfileId,
} from "@tetherbox/core";
import type { IntegrationCatalog } from "../profiles/integration-catalog.ts";
import type { AgentProcessRunner } from "./agent-process.ts";

type BinaryProbeResult =
  | { readonly kind: "present" }
  | { readonly kind: "missing" }
  | { readonly kind: "error"; readonly message: string };

export async function probeBinary(
  runner: AgentProcessRunner,
  binary: string,
): Promise<BinaryProbeResult> {
  const result = await runner.capture([
    "sh",
    "-c",
    'if command -v "$1" >/dev/null 2>&1; then printf present; else printf missing; fi',
    "_",
    binary,
  ]);

  if (result.code === 0) {
    const output = result.stdout.trim();

    if (output === "present") {
      return { kind: "present" };
    }

    if (output === "missing") {
      return { kind: "missing" };
    }

    return {
      kind: "error",
      message: result.stderr.trim() || `unexpected probe output for "${binary}"`,
    };
  }

  return { kind: "error", message: result.stderr.trim() || `failed to check "${binary}"` };
}

async function inspectCli(
  runner: AgentProcessRunner,
  cli: IntegrationCli,
  profileId: ProfileId | undefined,
): Promise<IntegrationCliStatus> {
  const probe = await probeBinary(runner, cli.binary);

  switch (probe.kind) {
    case "missing":
      return { kind: "missing" };
    case "error":
      return { kind: "error", message: probe.message };
    case "present":
      break;
    default: {
      const exhaustive: never = probe;

      return exhaustive;
    }
  }

  if (cli.auth === undefined) {
    return { kind: "installed", auth: "none" };
  }

  if (cli.auth.checkCommand === undefined || profileId === undefined) {
    return { kind: "installed", auth: "unknown" };
  }

  const check = await runner.capture(cli.auth.checkCommand, { profileId });

  return {
    kind: "installed",
    auth: check.code === 0 ? "authenticated" : "unauthenticated",
  };
}

export class CliStatusProbe {
  readonly #runner: AgentProcessRunner;
  readonly #catalog: IntegrationCatalog;

  constructor({ runner, catalog }: { runner: AgentProcessRunner; catalog: IntegrationCatalog }) {
    this.#runner = runner;
    this.#catalog = catalog;
  }

  async list(
    profileId: ProfileId | undefined,
  ): Promise<Omit<IntegrationCliStatusEntry, "installJob">[]> {
    return Promise.all(
      this.#catalog.clis().map(async (integration) => ({
        integrationId: integration.id,
        name: integration.name,
        binary: integration.cli.binary,
        hasInstall: integration.cli.install !== undefined,
        ...(integration.cli.install !== undefined
          ? { installDescription: integration.cli.install.description }
          : {}),
        hasAuth: integration.cli.auth !== undefined,
        enabledInAnyProfile: this.#catalog.isInAnyProfile(integration.id),
        status: await inspectCli(this.#runner, integration.cli, profileId),
      })),
    );
  }
}
