import {
  type OAuthPresetSummary,
  type OAuthStatusEntry,
  type IntegrationConfig,
  type IntegrationSummary,
} from "@tetherbox/core/app";
import { OAuthPresetInlineCard, IntegrationSecretInlineCard } from "../auth-setup/inline-cards.tsx";
import { findPresetLogin } from "../../lib/auth-status.ts";
import { CliAuthFlowPanel } from "../cli-setup/cli-auth-flow-panel.tsx";
import { type CliInstallRunner } from "../cli-setup/use-cli-install-runner.ts";
import { type IntegrationReadiness } from "../../lib/integration-readiness.ts";

export function IntegrationVmSetupPanels({
  profileId,
  integration,
  readiness,
  integrationConfig,
  oauthPresets,
  oauthLogins,
  installRunner,
}: {
  profileId: string;
  integration: IntegrationSummary;
  readiness: IntegrationReadiness | undefined;
  integrationConfig: IntegrationConfig;
  oauthPresets: readonly OAuthPresetSummary[];
  oauthLogins: readonly OAuthStatusEntry[];
  installRunner: CliInstallRunner;
}) {
  const missingSecretKeys = new Set(readiness?.missingSecrets.map((secret) => secret.key));
  const oauthPreset =
    integration.oauthPreset !== undefined
      ? oauthPresets.find((entry) => entry.id === integration.oauthPreset)
      : undefined;
  const oauthLogin =
    integration.oauthPreset !== undefined
      ? findPresetLogin(oauthLogins, integration.oauthPreset)
      : undefined;

  return (
    <>
      {integration.secrets.map((secret) => (
        <IntegrationSecretInlineCard
          key={secret.key}
          profileId={profileId}
          secret={secret}
          integrationConfig={integrationConfig}
          isConfigured={readiness?.isStatusLoaded === true && !missingSecretKeys.has(secret.key)}
        />
      ))}

      {oauthPreset !== undefined && (
        <OAuthPresetInlineCard
          profileId={profileId}
          preset={oauthPreset}
          activeLogin={oauthLogin}
        />
      )}

      {readiness?.cliEntry !== undefined && (
        <CliAuthFlowPanel
          profileId={profileId}
          entry={readiness.cliEntry}
          installRunner={installRunner}
          showStatusBadge={false}
        />
      )}

      {integration.setupNote !== undefined && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          {integration.setupNote}
        </p>
      )}
    </>
  );
}
