import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { BoxIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { profilesQueryOptions } from "../../lib/queries.ts";
import { ProfileForm } from "../profile-form.tsx";
import { ProfileManager, SettingsManagerHome } from "../profile-manager/profile-manager.tsx";
import { useProfileNavigation } from "../profile-manager/use-profile-navigation.ts";
import { parseManageTarget } from "../profile-manager/views.ts";
import { SectionHeader, SettingGroup } from "./shared.tsx";

const settingsTabRoute = getRouteApi("/settings/$tab");

export function ProfilesSection() {
  const profileNav = useProfileNavigation();
  const target = settingsTabRoute.useSearch({ select: parseManageTarget });
  const creating = settingsTabRoute.useSearch({ select: (search) => search.newProfile === true });

  return (
    <>
      {target === undefined ? (
        <ProfileList />
      ) : (
        <ProfileManager
          key={target.profileId}
          profileId={target.profileId}
          view={target.view}
          wizardPresentation="dialog"
          onViewChange={(view) => profileNav.showView(target.profileId, view)}
          renderHome={(props) => (
            <SettingsManagerHome
              {...props}
              onBack={profileNav.showProfiles}
              onDeleted={profileNav.showProfiles}
            />
          )}
        />
      )}
      <ResponsiveDialog
        open={creating}
        onOpenChange={(open) => {
          if (!open) {
            profileNav.closeCreate();
          }
        }}
      >
        <ResponsiveDialogContent dialogClassName="flex max-h-[85vh] flex-col sm:max-w-md">
          <ProfileForm
            idPrefix="create-profile"
            title="New profile"
            mode={{ kind: "create" }}
            secondaryAction={
              <Button type="button" variant="outline" onClick={profileNav.closeCreate}>
                Cancel
              </Button>
            }
            renderHeader={({ title, description }) => (
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
            )}
            renderFooter={(actions) => <ResponsiveDialogFooter>{actions}</ResponsiveDialogFooter>}
            onSaved={profileNav.showCreatedProfile}
          />
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}

function ProfileList() {
  const profileNav = useProfileNavigation();
  const profilesQuery = useQuery(profilesQueryOptions);
  const profiles = profilesQuery.data?.profiles ?? [];

  let content = (
    <>
      {profiles.map((profile) => (
        <button
          key={profile.id}
          type="button"
          onClick={() => profileNav.openManager(profile.id)}
          className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
        >
          <Buddy {...profile.buddy} size={30} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{profile.name}</div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {profile.id} · {profile.integrationCount} integrations
            </div>
          </div>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </>
  );

  if (profilesQuery.isPending) {
    content = (
      <div className="flex justify-center p-6">
        <Spinner className="size-4 text-muted-foreground" />
      </div>
    );
  } else if (profilesQuery.error !== null) {
    content = (
      <div className="px-4 py-4 text-xs text-destructive">{profilesQuery.error.message}</div>
    );
  }

  const newProfileButton = (
    <Button size="sm" onClick={profileNav.openCreate}>
      <PlusIcon data-icon="inline-start" />
      <span>New profile</span>
    </Button>
  );
  const empty =
    profilesQuery.isSuccess && profiles.length === 0 ? (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BoxIcon />
          </EmptyMedia>
          <EmptyTitle>No profiles yet</EmptyTitle>
          <EmptyDescription>
            Each profile keeps its own memory, integrations, and conversations.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{newProfileButton}</EmptyContent>
      </Empty>
    ) : undefined;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Profiles"
        description="Each profile has its own memory, integrations, modules, cron jobs, and sessions."
      />
      <SettingGroup title="All profiles" action={newProfileButton} empty={empty}>
        {content}
      </SettingGroup>
    </div>
  );
}
