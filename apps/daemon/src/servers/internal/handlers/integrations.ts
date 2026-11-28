import { integrationPath, RpcError, type IntegrationCopyHandlers } from "@tetherbox/core";
import type { IntegrationCatalog } from "../../../profiles/integration-catalog.ts";
import type { ProfileRegistry } from "../../../profiles/registry.ts";
import { requireProfile } from "../../app/handlers/require-profile.ts";

export function createIntegrationCopyHandlers({
  registry,
  catalog,
}: {
  registry: ProfileRegistry;
  catalog: IntegrationCatalog;
}): IntegrationCopyHandlers {
  return {
    list(run) {
      const profile = requireProfile(registry, run.profileId);

      return catalog.all().map((integration) => ({
        id: integration.catalogId,
        name: integration.name,
        kind: integration.kind,
        source:
          integration.source.kind === "builtin"
            ? { kind: "builtin" }
            : { kind: "agent", profileName: catalog.profileName(integration.source.profileId) },
        inThisProfile: catalog.has(profile, integration),
      }));
    },
    async add(run, { integrationId }) {
      const integration = await catalog.copyIntegration({
        target: requireProfile(registry, run.profileId),
        integrationId,
      });
      const load = await registry.reload(run.profileId);

      if (load.kind === "invalid") {
        throw new RpcError(400, load.issues.map((issue) => issue.message).join("; "));
      }

      return {
        id: integration.catalogId,
        name: integration.name,
        path: integrationPath(integration),
      };
    },
  };
}
