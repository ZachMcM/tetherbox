import type { Integration, IntegrationCli, IntegrationCliAuth } from "@tetherbox/core";
import { starters } from "@tetherbox/starters";
import type { ProfileRegistry } from "../profiles/registry.ts";

export interface CliAuthIntegration {
  readonly integrationId: string;
  readonly cli: IntegrationCli & { readonly auth: IntegrationCliAuth };
}

/** Every integration with a CLI, from the starters and from every loaded profile, one per id. */
export class CliCatalog {
  readonly #registry: ProfileRegistry;

  constructor(registry: ProfileRegistry) {
    this.#registry = registry;
  }

  all(): (Integration & { readonly cli: IntegrationCli })[] {
    const seen = new Set<string>();
    const candidates = [
      ...starters.flatMap((starter) => (starter.kind === "mcp" ? [] : [starter])),
      ...this.#registry.all().flatMap((profile) => profile.integrations),
    ];

    return candidates.flatMap((integration) => {
      if (integration.cli === undefined || seen.has(integration.id)) {
        return [];
      }

      seen.add(integration.id);

      return [{ ...integration, cli: integration.cli }];
    });
  }

  get(integrationId: string): IntegrationCli | undefined {
    return this.all().find((integration) => integration.id === integrationId)?.cli;
  }

  getAuth(integrationId: string): CliAuthIntegration | undefined {
    const cli = this.get(integrationId);

    return cli?.auth === undefined ? undefined : { integrationId, cli: { ...cli, auth: cli.auth } };
  }

  isInAnyProfile(integrationId: string): boolean {
    return this.#registry
      .all()
      .some((profile) =>
        profile.integrations.some((integration) => integration.id === integrationId),
      );
  }
}
