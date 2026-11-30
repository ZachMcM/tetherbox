import {
  entryNameSchema,
  type OAuthPresetSummary,
  type OAuthProviderId,
  type OAuthStatusEntry,
  type IntegrationConfig,
  type IntegrationSummary,
} from "@tetherbox/core/app";
import { OAuthPresetInlineCard, IntegrationSecretInlineCard } from "../auth-setup/inline-cards.tsx";
import { McpConnectForm } from "../auth-setup/mcp-connect-form.tsx";
import { OAuthPresetCredentialsForm } from "../auth-setup/oauth-preset-forms.tsx";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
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
  sharedOAuthProviders,
  showAllClis = false,
  showStatusBadges = true,
}: {
  profileId: string | undefined;
  integration: IntegrationSummary;
  readiness: IntegrationReadiness | undefined;
  integrationConfig: IntegrationConfig;
  oauthPresets: readonly OAuthPresetSummary[];
  oauthLogins: readonly OAuthStatusEntry[];
  installRunner: CliInstallRunner;
  sharedOAuthProviders?: ReadonlySet<OAuthProviderId> | undefined;
  showAllClis?: boolean;
  showStatusBadges?: boolean;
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
  const mcpName = entryNameSchema.safeParse(integration.id);
  const showCliPanel =
    readiness?.cliEntry !== undefined &&
    (showAllClis ||
      integration.cli?.hasAuth === true ||
      readiness.cliEntry.status.kind === "error");

  return (
    <>
      {profileId !== undefined &&
        integration.secrets.map((secret) => (
          <IntegrationSecretInlineCard
            key={secret.key}
            profileId={profileId}
            secret={secret}
            integrationConfig={integrationConfig}
            isConfigured={readiness?.isStatusLoaded === true && !missingSecretKeys.has(secret.key)}
            showStatusBadge={showStatusBadges}
          />
        ))}

      {oauthPreset !== undefined &&
        profileId === undefined &&
        !oauthPreset.hasClientCredentials &&
        sharedOAuthProviders?.has(oauthPreset.provider) !== true && (
          <OAuthPresetCredentialsForm preset={oauthPreset} />
        )}

      {oauthPreset !== undefined && profileId !== undefined && (
        <OAuthPresetInlineCard
          profileId={profileId}
          preset={oauthPreset}
          activeLogin={oauthLogin}
          credentialsHandledExternally={sharedOAuthProviders?.has(oauthPreset.provider) === true}
          showStatusBadge={showStatusBadges}
        />
      )}

      {profileId !== undefined && mcpName.success && integration.mcpServer !== undefined && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">{integration.name} MCP server</span>
            {showStatusBadges && readiness?.missingMcpLogin === false && (
              <StatusBadge status="success">Connected</StatusBadge>
            )}
          </div>
          {readiness?.missingMcpLogin === true && (
            <McpConnectForm profileId={profileId} name={mcpName.data} />
          )}
        </div>
      )}

      {showCliPanel && readiness?.cliEntry !== undefined && (
        <CliAuthFlowPanel
          profileId={profileId}
          entry={readiness.cliEntry}
          installRunner={installRunner}
          showStatusBadge={showStatusBadges}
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
