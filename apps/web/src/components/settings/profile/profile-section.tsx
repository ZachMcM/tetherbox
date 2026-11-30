import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { OAuthPresetSummary, ProfileDetail } from "@tetherbox/core/app";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { appClient, queryKeys, unwrapJson } from "../../../lib/api.ts";
import { SecretFormView, SecretsGroup, type SecretViewMode } from "../secrets-section.tsx";
import { SectionHeader } from "../shared.tsx";
import { AutomationGroup } from "./automation-group.tsx";
import { ConnectionsGroup, ConnectPresetView, CustomOAuthView } from "./connections-group.tsx";
import { AddMcpServerView, McpServersGroup } from "./mcp-servers-group.tsx";
import { DangerZone } from "./danger-zone.tsx";
import { ProfileModelGroup } from "./profile-model-group.tsx";
import { IntegrationsGroup } from "./integrations-group.tsx";

type ProfileSubView =
  | { kind: "secret"; mode: SecretViewMode }
  | { kind: "connect-preset"; preset: OAuthPresetSummary }
  | { kind: "custom-oauth" }
  | { kind: "add-mcp" };

export function ProfileSettingsSection({
  profileId,
  onBack,
  onDeleted,
}: {
  profileId: string;
  onDeleted: () => void;
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const [subView, setSubView] = useState<ProfileSubView | null>(null);

  const profileQuery = useQuery({
    queryKey: queryKeys.profile(profileId),
    queryFn: async () =>
      unwrapJson(await appClient.profiles[":profileId"].$get({ param: { profileId } })),
  });

  const applyProfileUpdate = (data: { profile: ProfileDetail }) => {
    queryClient.setQueryData(queryKeys.profile(profileId), data);
    void queryClient.invalidateQueries({ queryKey: queryKeys.profiles });
  };

  if (subView !== null) {
    const close = () => setSubView(null);

    switch (subView.kind) {
      case "secret":
        return (
          <SecretFormView
            scope={{ kind: "profile", profileId }}
            mode={subView.mode}
            onClose={close}
          />
        );
      case "connect-preset":
        return <ConnectPresetView profileId={profileId} preset={subView.preset} onClose={close} />;
      case "custom-oauth":
        return <CustomOAuthView profileId={profileId} onClose={close} />;
      case "add-mcp":
        return (
          <AddMcpServerView profileId={profileId} onClose={close} onSaved={applyProfileUpdate} />
        );
      default: {
        const exhaustive: never = subView;

        return exhaustive;
      }
    }
  }

  if (profileQuery.isPending) {
    return (
      <div className="flex flex-1 items-center justify-center py-12">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }

  const profile = profileQuery.data?.profile;

  if (profileQuery.error !== null || profile === undefined) {
    return (
      <div className="text-sm text-muted-foreground">
        {profileQuery.error?.message ?? "Profile not found."}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        onBack={onBack}
        title={
          <span className="flex items-center gap-3">
            <Buddy {...profile.buddy} size={32} />
            {profile.name}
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

      <ProfileModelGroup profile={profile} onUpdated={applyProfileUpdate} />
      <div className="space-y-1">
        <h3 className="text-base font-semibold">Integrations</h3>
        <p className="text-xs text-muted-foreground">
          What this profile can use. Add a starter, connect any remote MCP server, or ask the agent
          to write a skill or module.
        </p>
      </div>
      <McpServersGroup
        profile={profile}
        onAddAny={() => setSubView({ kind: "add-mcp" })}
        onUpdated={applyProfileUpdate}
      />
      <IntegrationsGroup profile={profile} onUpdated={applyProfileUpdate} />
      <ConnectionsGroup
        profileId={profile.id}
        onConnectPreset={(preset) => setSubView({ kind: "connect-preset", preset })}
        onAddCustom={() => setSubView({ kind: "custom-oauth" })}
      />
      <SecretsGroup
        scope={{ kind: "profile", profileId: profile.id }}
        title="Secrets"
        onAdd={() => setSubView({ kind: "secret", mode: { kind: "create" } })}
        onEdit={(entry) => setSubView({ kind: "secret", mode: { kind: "edit", entry } })}
      />
      <AutomationGroup profile={profile} />
      <DangerZone profile={profile} onDeleted={onDeleted} />
    </div>
  );
}
