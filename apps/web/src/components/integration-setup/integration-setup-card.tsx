import { useState } from "react";
import {
  type OAuthPresetSummary,
  type OAuthProviderId,
  type OAuthStatusEntry,
  type IntegrationConfig,
  type IntegrationSummary,
} from "@tetherbox/core/app";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { type CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import { IntegrationIcon } from "../integration-icons.tsx";
import {
  isIntegrationConfigValid,
  type IntegrationReadiness,
} from "../../lib/integration-readiness.ts";
import { IntegrationBadges } from "./integration-badges.tsx";
import {
  IntegrationConfigFields,
  type IntegrationConnectionState,
} from "./integration-config-fields.tsx";
import { IntegrationVmSetupPanels } from "./integration-vm-setup-panels.tsx";

function IntegrationSetupStatusBadge({
  readiness,
  integration,
  allReady,
  connectionState,
}: {
  readiness: IntegrationReadiness;
  integration: IntegrationSummary;
  allReady: boolean;
  connectionState: IntegrationConnectionState;
}) {
  if (readiness.cliEntry?.status.kind === "error") {
    return <StatusBadge status="error">Error</StatusBadge>;
  }

  if (connectionState === "failed") {
    return <StatusBadge status="error">Connection failed</StatusBadge>;
  }

  if (connectionState === "checking") {
    return <StatusBadge status="pending">Testing…</StatusBadge>;
  }

  if (allReady && (!integration.hasConnectionCheck || connectionState === "connected")) {
    return <StatusBadge status="success">Ready</StatusBadge>;
  }

  if (allReady && integration.hasConnectionCheck) {
    return <StatusBadge status="attention">Not tested</StatusBadge>;
  }

  return <StatusBadge status="attention">Needs setup</StatusBadge>;
}

export function IntegrationSetupCard({
  idPrefix,
  integration,
  readiness,
  integrationConfig,
  fieldErrors,
  oauthPresets,
  oauthLogins,
  installRunner,
  sharedOAuthProviders,
  refreshNonce = 0,
  onConfigChange,
}: {
  idPrefix: string;
  integration: IntegrationSummary;
  readiness: IntegrationReadiness;
  integrationConfig: IntegrationConfig;
  fieldErrors: Readonly<Record<string, string>>;
  oauthPresets: readonly OAuthPresetSummary[];
  oauthLogins: readonly OAuthStatusEntry[];
  installRunner: CliInstallRunner;
  sharedOAuthProviders?: ReadonlySet<OAuthProviderId> | undefined;
  refreshNonce?: number;
  onConfigChange: (integrationId: string, fieldKey: string, value: string) => void;
}) {
  const configReady = isIntegrationConfigValid(integration, integrationConfig);
  const allReady = readiness.isVmReady && configReady;
  const hasConfigFields = integration.configFields.length > 0;
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const [connectionState, setConnectionState] = useState<IntegrationConnectionState>("idle");
  const expanded = userExpanded ?? (!allReady || hasConfigFields);

  return (
    <div className="rounded-xl border border-border bg-card">
      <button
        type="button"
        onClick={() => setUserExpanded(!expanded)}
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left"
      >
        <div className="flex min-w-0 items-center gap-2">
          {expanded ? (
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <IntegrationIcon integration={integration} />
          <span className="truncate text-sm font-semibold">{integration.name}</span>
          <IntegrationBadges integration={integration} />
        </div>

        <IntegrationSetupStatusBadge
          readiness={readiness}
          integration={integration}
          allReady={allReady}
          connectionState={connectionState}
        />
      </button>

      <div
        className={expanded ? "space-y-4 border-t border-border px-3.5 py-3" : "hidden"}
        hidden={!expanded}
      >
        {hasConfigFields && (
          <IntegrationConfigFields
            idPrefix={idPrefix}
            checkTarget={{ kind: "starter" }}
            integration={integration}
            values={integrationConfig[integration.id] ?? {}}
            fieldErrors={fieldErrors}
            canTestConnection={!readiness.needsBinaryInstall}
            refreshNonce={refreshNonce}
            onConnectionStateChange={setConnectionState}
            onChange={(fieldKey, value) => onConfigChange(integration.id, fieldKey, value)}
          />
        )}

        <IntegrationVmSetupPanels
          profileId={undefined}
          integration={integration}
          readiness={readiness}
          integrationConfig={integrationConfig}
          oauthPresets={oauthPresets}
          oauthLogins={oauthLogins}
          installRunner={installRunner}
          sharedOAuthProviders={sharedOAuthProviders}
          showStatusBadges={false}
        />
      </div>
    </div>
  );
}
