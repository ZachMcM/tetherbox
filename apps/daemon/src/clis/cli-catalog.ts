import type { Integration, IntegrationCli, IntegrationCliAuth } from "@tetherbox/core";
import { starters } from "@tetherbox/starters";
import type { IntegrationRegistry } from "../profiles/integrations.ts";

export interface CliAuthIntegration {
  readonly integrationId: string;
  readonly cli: IntegrationCli & { readonly auth: IntegrationCliAuth };
}

export class CliCatalog {
  readonly #registry: IntegrationRegistry;

  constructor(registry: IntegrationRegistry) {
    this.#registry = registry;
  }

  all(): (Integration & { readonly cli: IntegrationCli })[] {
    const seen = new Set<string>();
    const candidates = [
      ...this.#registry.current().integrations,
      ...starters.filter((starter) => starter.kind !== "mcp"),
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

  isInstalled(integrationId: string): boolean {
    return this.#registry
      .current()
      .integrations.some((integration) => integration.id === integrationId);
  }
}
