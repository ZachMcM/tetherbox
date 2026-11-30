import { Button } from "@tetherbox/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@tetherbox/ui/components/dialog";
import { ProfileForm } from "../profile-form.tsx";
import { ProfileManager } from "./profile-manager.tsx";
import { useProfileDialog } from "./use-profile-dialog.ts";
import type { ProfileDialogTarget } from "./views.ts";

export function ProfileDialog({ target }: { target: ProfileDialogTarget | undefined }) {
  const profileDialog = useProfileDialog();

  return (
    <Dialog
      open={target !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          profileDialog.close();
        }
      }}
    >
      {target?.kind === "create" && (
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-md">
          <ProfileForm
            idPrefix="create-profile"
            title="New profile"
            mode={{ kind: "create" }}
            secondaryAction={
              <Button type="button" variant="outline" onClick={profileDialog.close}>
                Cancel
              </Button>
            }
            renderHeader={({ title, description }) => (
              <DialogHeader>
                <DialogTitle>{title}</DialogTitle>
                <DialogDescription>{description}</DialogDescription>
              </DialogHeader>
            )}
            renderFooter={(actions) => <DialogFooter>{actions}</DialogFooter>}
            onSaved={profileDialog.showCreatedProfile}
          />
        </DialogContent>
      )}
      {target?.kind === "manage" && (
        <DialogContent className="flex h-[min(85vh,760px)] flex-col gap-0 p-0 sm:max-w-2xl">
          <DialogTitle className="sr-only">Manage profile</DialogTitle>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <ProfileManager
              key={target.profileId}
              profileId={target.profileId}
              view={target.view}
              variant={{ kind: "dialog", onDeleted: profileDialog.close }}
              onViewChange={(view) => profileDialog.showView(target.profileId, view)}
            />
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
