import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ProfileDetail, SecretKey } from "@tetherbox/core/app";
import { AlertCircleIcon, PlusIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  oauthPresetsQueryOptions,
  profileDetailQueryOptions,
  secretListQueryOptions,
} from "../../lib/queries.ts";
import { SecretFormView, SecretsGroup } from "../settings/secrets-section.tsx";
import { AddView } from "./add-view.tsx";
import { AutomationGroup } from "./automation-group.tsx";
import { ConnectionsGroup, ConnectPresetView, CustomOAuthView } from "./connections-group.tsx";
import { DangerZone } from "./danger-zone.tsx";
import { IntegrationList } from "./integration-list.tsx";
import { IntegrationWizard } from "./integration-wizard.tsx";
import { CustomMcpWizard, McpServerWizard } from "./mcp-wizard.tsx";
import { ProfileModelGroup } from "./profile-model-group.tsx";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import { HOME_VIEW, type ManagerView } from "./views.ts";
import { CenteredSpinner } from "./wizard-shell.tsx";

type ProfileManagerVariant =
  | { kind: "dialog"; onDeleted: () => void }
  | { kind: "onboarding"; renderHome: (profile: ProfileDetail) => ReactNode };

export function ProfileManager({
  profileId,
  view,
  variant,
  onViewChange,
  onComplete,
}: {
  profileId: string;
  view: ManagerView;
  variant: ProfileManagerVariant;
  onViewChange: (view: ManagerView) => void;
  onComplete?: () => void;
}) {
  const profileQuery = useQuery(profileDetailQueryOptions(profileId));
  const profile = profileQuery.data?.profile;

  if (profileQuery.isPending) {
    return <CenteredSpinner />;
  }

  if (profile === undefined) {
    return (
      <p className="text-sm text-muted-foreground">
        {profileQuery.error?.message ?? "Profile not found."}
      </p>
    );
  }

  const goHome = () => onViewChange(HOME_VIEW);
  const goAdd = () => onViewChange({ kind: "add" });

  switch (view.kind) {
    case "home":
      return variant.kind === "dialog" ? (
        <ManagerHome profile={profile} onOpen={onViewChange} onDeleted={variant.onDeleted} />
      ) : (
        variant.renderHome(profile)
      );
    case "add":
      return <AddView profile={profile} onOpen={onViewChange} onBack={goHome} />;
    case "integration":
      return (
        <IntegrationWizard
          key={`${view.integrationKind}/${view.id}/${view.focus ?? ""}`}
          profile={profile}
          integrationKind={view.integrationKind}
          id={view.id}
          focus={view.focus}
          onBack={goHome}
          onAddAnother={goAdd}
          onComplete={onComplete}
        />
      );
    case "mcp":
      return (
        <McpServerWizard
          key={view.name}
          profile={profile}
          name={view.name}
          onBack={goHome}
          onAddAnother={goAdd}
          onComplete={onComplete}
        />
      );
    case "custom-mcp":
      return (
        <CustomMcpWizard
          profile={profile}
          onBack={goHome}
          onCreated={(name) => onViewChange({ kind: "mcp", name })}
        />
      );
    case "new-secret":
      return (
        <SecretFormView
          scope={{ kind: "profile", profileId }}
          mode={{ kind: "create" }}
          onClose={goHome}
        />
      );
    case "edit-secret":
      return <EditSecretLoader profileId={profileId} secretKey={view.key} onClose={goHome} />;
    case "custom-oauth":
      return <CustomOAuthView profileId={profileId} onClose={goHome} />;
    case "connect-preset":
      return <ConnectPresetLoader profileId={profileId} presetId={view.preset} onClose={goHome} />;
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
}

function ManagerHome({
  profile,
  onOpen,
  onDeleted,
}: {
  profile: ProfileDetail;
  onOpen: (view: ManagerView) => void;
  onDeleted: () => void;
}) {
  const applyUpdate = useApplyProfileUpdate();

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 pr-8">
        <Buddy {...profile.buddy} size={36} />
        <div className="min-w-0">
          <h2 className="truncate font-heading text-xl font-semibold tracking-tight">
            {profile.name}
          </h2>
          <p className="text-xs text-muted-foreground">Profile ID: {profile.id}</p>
        </div>
      </div>

      {profile.issues.length > 0 && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Profile validation issues</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {profile.issues.map((issue) => (
                <li key={`${issue.file}:${issue.message}`}>
                  <code>{issue.file}</code>: {issue.message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <ProfileModelGroup profile={profile} onUpdated={applyUpdate} />
      <IntegrationsSection profile={profile} onOpen={onOpen} />
      <ConnectionsGroup
        profileId={profile.id}
        onConnectPreset={(preset) => onOpen({ kind: "connect-preset", preset: preset.id })}
        onAddCustom={() => onOpen({ kind: "custom-oauth" })}
      />
      <SecretsGroup
        scope={{ kind: "profile", profileId: profile.id }}
        title="Secrets"
        onAdd={() => onOpen({ kind: "new-secret" })}
        onEdit={(entry) => onOpen({ kind: "edit-secret", key: entry.key })}
      />
      <AutomationGroup profile={profile} />
      <DangerZone profile={profile} onDeleted={onDeleted} />
    </div>
  );
}

function IntegrationsSection({
  profile,
  onOpen,
}: {
  profile: ProfileDetail;
  onOpen: (view: ManagerView) => void;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold">Integrations</h3>
          <p className="text-xs text-muted-foreground">
            What this profile can use. Add a starter, connect any remote MCP server, or ask the
            agent to write a skill or module.
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => onOpen({ kind: "add" })}>
          <PlusIcon data-icon="inline-start" />
          <span>Add</span>
        </Button>
      </div>
      <IntegrationList profile={profile} onOpen={onOpen} />
    </section>
  );
}

function EditSecretLoader({
  profileId,
  secretKey,
  onClose,
}: {
  profileId: string;
  secretKey: SecretKey;
  onClose: () => void;
}) {
  const secretsQuery = useQuery(secretListQueryOptions({ kind: "profile", profileId }));
  const entry = secretsQuery.data?.secrets.find((secret) => secret.key === secretKey);

  if (secretsQuery.isPending) {
    return <CenteredSpinner />;
  }

  return entry === undefined ? (
    <p className="text-sm text-muted-foreground">
      {secretsQuery.error?.message ?? `This profile has no secret named ${secretKey}.`}
    </p>
  ) : (
    <SecretFormView
      scope={{ kind: "profile", profileId }}
      mode={{ kind: "edit", entry }}
      onClose={onClose}
    />
  );
}

function ConnectPresetLoader({
  profileId,
  presetId,
  onClose,
}: {
  profileId: string;
  presetId: string;
  onClose: () => void;
}) {
  const presetsQuery = useQuery(oauthPresetsQueryOptions);
  const preset = presetsQuery.data?.presets.find((entry) => entry.id === presetId);

  if (presetsQuery.isPending) {
    return <CenteredSpinner />;
  }

  return preset === undefined ? (
    <p className="text-sm text-muted-foreground">
      {presetsQuery.error?.message ?? `No OAuth preset named ${presetId}.`}
    </p>
  ) : (
    <ConnectPresetView profileId={profileId} preset={preset} onClose={onClose} />
  );
}
