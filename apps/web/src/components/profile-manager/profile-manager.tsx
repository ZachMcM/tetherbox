import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ProfileDetail, SecretKey } from "@tetherbox/core/app";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Buddy } from "@tetherbox/ui/components/buddy";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
} from "@tetherbox/ui/components/responsive-dialog";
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
import { WizardPresentationProvider, type WizardPresentation } from "./wizard-shell.tsx";
import { CenteredSpinner } from "../centered-spinner.tsx";

interface ManagerHomeProps {
  profile: ProfileDetail;
  onOpen: (view: ManagerView) => void;
  onAdd: () => void;
}

type WizardView = Exclude<ManagerView, { kind: "home" } | { kind: "add" }>;

function isWizardView(view: ManagerView): view is WizardView {
  return view.kind !== "home" && view.kind !== "add";
}

export function ProfileManager({
  profileId,
  view,
  wizardPresentation = "card",
  renderHome,
  onViewChange,
}: {
  profileId: string;
  view: ManagerView;
  wizardPresentation?: WizardPresentation;
  renderHome: (props: ManagerHomeProps) => ReactNode;
  onViewChange: (view: ManagerView) => void;
}) {
  const profileQuery = useQuery(profileDetailQueryOptions(profileId));
  const profile = profileQuery.data?.profile;
  const openWizard = isWizardView(view) ? view : null;
  const [lastWizard, setLastWizard] = useState(openWizard);

  if (openWizard !== null && JSON.stringify(openWizard) !== JSON.stringify(lastWizard)) {
    setLastWizard(openWizard);
  }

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

  const renderWizard = (wizard: WizardView) => {
    switch (wizard.kind) {
      case "integration":
        return (
          <IntegrationWizard
            key={`${wizard.integrationKind}/${wizard.id}`}
            profile={profile}
            integrationKind={wizard.integrationKind}
            id={wizard.id}
            onBack={goHome}
          />
        );
      case "mcp":
        return (
          <McpServerWizard key={wizard.name} profile={profile} name={wizard.name} onBack={goHome} />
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
        return <EditSecretLoader profileId={profileId} secretKey={wizard.key} onClose={goHome} />;
      case "custom-oauth":
        return <CustomOAuthView profileId={profileId} onClose={goHome} />;
      default: {
        const exhaustive: never = wizard;

        return exhaustive;
      }
    }
  };

  if (openWizard !== null && wizardPresentation === "card") {
    return renderWizard(openWizard);
  }

  const shownWizard = openWizard ?? lastWizard;

  return (
    <>
      {renderHome({ profile, onOpen: onViewChange, onAdd: goAdd })}
      <StarterPickerDialog
        profile={profile}
        open={view.kind === "add"}
        onClose={goHome}
        onOpen={onViewChange}
      />
      {wizardPresentation === "dialog" && (
        <ResponsiveDialog
          open={openWizard !== null}
          onOpenChange={(open) => {
            if (!open) {
              goHome();
            }
          }}
        >
          <ResponsiveDialogContent dialogClassName="flex max-h-[85vh] flex-col sm:max-w-xl">
            <WizardPresentationProvider value="dialog">
              {shownWizard !== null && renderWizard(shownWizard)}
            </WizardPresentationProvider>
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      )}
    </>
  );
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

      <section className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="font-heading text-base font-semibold">Integrations</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              What this profile can use. Add a starter, connect any remote MCP server, or ask the
              agent to write a skill or module.
            </p>
          </div>
          {hasIntegrations(profile) && <AddIntegrationButton onClick={onAdd} />}
        </div>
        <IntegrationList profile={profile} onOpen={onOpen} onAdd={onAdd} />
      </section>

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
