import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ProfileDetail, SecretKey } from "@tetherbox/core/app";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Buddy } from "@tetherbox/ui/components/buddy";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@tetherbox/ui/components/card";
import { profileDetailQueryOptions, profileSecretsQueryOptions } from "../../lib/queries.ts";
import { SectionHeader } from "../settings/shared.tsx";
import { StarterPickerDialog } from "./starter-picker.tsx";
import { AutomationGroup } from "./automation-group.tsx";
import { ConnectionsGroup, CustomOAuthView } from "./connections-group.tsx";
import { DangerZone } from "./danger-zone.tsx";
import { SecretFormView, SecretsGroup } from "./secrets-group.tsx";
import { AddIntegrationButton, hasIntegrations, IntegrationList } from "./integration-list.tsx";
import { IntegrationWizard } from "./integration-wizard.tsx";
import { CustomMcpWizard, McpServerWizard } from "./mcp-wizard.tsx";
import { ProfileModelGroup } from "./profile-model-group.tsx";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import { HOME_VIEW, type ManagerView } from "./views.ts";
import { CenteredSpinner } from "./wizard-shell.tsx";

export interface ManagerHomeProps {
  profile: ProfileDetail;
  onOpen: (view: ManagerView) => void;
  onAdd: () => void;
}

export function ProfileManager({
  profileId,
  view,
  renderHome,
  onViewChange,
  onComplete,
}: {
  profileId: string;
  view: ManagerView;
  renderHome: (props: ManagerHomeProps) => ReactNode;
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
    case "add":
      return (
        <>
          {renderHome({ profile, onOpen: onViewChange, onAdd: goAdd })}
          <StarterPickerDialog
            profile={profile}
            open={view.kind === "add"}
            onClose={goHome}
            onOpen={onViewChange}
          />
        </>
      );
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
      return <SecretFormView profileId={profileId} mode={{ kind: "create" }} onClose={goHome} />;
    case "edit-secret":
      return <EditSecretLoader profileId={profileId} secretKey={view.key} onClose={goHome} />;
    case "custom-oauth":
      return <CustomOAuthView profileId={profileId} onClose={goHome} />;
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
}

export function SettingsManagerHome({
  profile,
  onOpen,
  onAdd,
  onBack,
  onDeleted,
}: ManagerHomeProps & { onBack: () => void; onDeleted: () => void }) {
  const applyUpdate = useApplyProfileUpdate();

  return (
    <div className="space-y-6">
      <SectionHeader
        onBack={onBack}
        title={
          <span className="flex min-w-0 items-center gap-3">
            <Buddy {...profile.buddy} size={32} />
            <span className="truncate">{profile.name}</span>
          </span>
        }
        description={`Profile ID: ${profile.id}`}
      />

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

      <Card>
        <CardHeader>
          <CardTitle>Integrations</CardTitle>
          <CardDescription>
            What this profile can use. Add a starter, connect any remote MCP server, or ask the
            agent to write a skill or module.
          </CardDescription>
          {hasIntegrations(profile) && (
            <CardAction>
              <AddIntegrationButton variant="outline" onClick={onAdd} />
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          <IntegrationList profile={profile} onOpen={onOpen} onAdd={onAdd} />
        </CardContent>
      </Card>

      <ConnectionsGroup
        profileId={profile.id}
        onAddCustom={() => onOpen({ kind: "custom-oauth" })}
      />
      <SecretsGroup
        profileId={profile.id}
        onAdd={() => onOpen({ kind: "new-secret" })}
        onEdit={(entry) => onOpen({ kind: "edit-secret", key: entry.key })}
      />
      <AutomationGroup profile={profile} />
      <DangerZone profile={profile} onDeleted={onDeleted} />
    </div>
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
  const secretsQuery = useQuery(profileSecretsQueryOptions(profileId));
  const entry = secretsQuery.data?.secrets.find((secret) => secret.key === secretKey);

  if (secretsQuery.isPending) {
    return <CenteredSpinner />;
  }

  if (entry?.binding.kind === "mcp-client") {
    return (
      <p className="text-sm text-muted-foreground">
        {secretKey} is an OAuth app credential. Change it from the MCP server's sign-in.
      </p>
    );
  }

  return entry === undefined ? (
    <p className="text-sm text-muted-foreground">
      {secretsQuery.error?.message ?? `This profile has no secret named ${secretKey}.`}
    </p>
  ) : (
    <SecretFormView profileId={profileId} mode={{ kind: "edit", entry }} onClose={onClose} />
  );
}
