import { useQuery } from "@tanstack/react-query";
import type { ProfileId } from "@tetherbox/core/app";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { profileDetailQueryOptions } from "../../lib/queries.ts";
import { CenteredSpinner } from "../centered-spinner.tsx";
import { SectionHeader } from "../settings/shared.tsx";
import { ProfileIntegrationsGroup } from "../integrations/profile-integrations-group.tsx";
import { AutomationGroup } from "./automation-group.tsx";
import { DangerZone } from "./danger-zone.tsx";
import { ProfileModelGroup } from "./profile-model-group.tsx";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import { WebhooksGroup } from "./webhooks-group.tsx";

export function SettingsManagerHome({
  profileId,
  onBack,
  onDeleted,
}: {
  profileId: ProfileId;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const query = useQuery(profileDetailQueryOptions(profileId));
  const applyUpdate = useApplyProfileUpdate();

  if (query.isPending) {
    return <CenteredSpinner />;
  }

  if (query.error !== null) {
    return <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>;
  }

  const { profile } = query.data;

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

      <ProfileIntegrationsGroup profileId={profile.id} />
      <AutomationGroup profile={profile} />
      <WebhooksGroup profile={profile} />
      <DangerZone profile={profile} onDeleted={onDeleted} />
    </div>
  );
}
