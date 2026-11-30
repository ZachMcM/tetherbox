import { useNavigate } from "@tanstack/react-router";
import type { ProfileId } from "@tetherbox/core/app";
import {
  HOME_VIEW,
  profileDialogSearch,
  type ManagerView,
  type ProfileDialogTarget,
} from "./views.ts";

export function useProfileDialog() {
  const navigate = useNavigate();

  const show = (target: ProfileDialogTarget | null, replace: boolean) =>
    void navigate({
      to: ".",
      search: (prev) => {
        const { settings: _settings, manage: _manage, newProfile: _newProfile, ...rest } = prev;

        return { ...rest, ...profileDialogSearch(target) };
      },
      replace,
    });

  return {
    openCreate: () => show({ kind: "create" }, false),
    openManager: (profileId: ProfileId, view: ManagerView = HOME_VIEW) =>
      show({ kind: "manage", profileId, view }, false),
    showView: (profileId: ProfileId, view: ManagerView) =>
      show({ kind: "manage", profileId, view }, true),
    showCreatedProfile: (profileId: ProfileId) =>
      void navigate({
        to: "/",
        search: {
          profile: profileId,
          ...profileDialogSearch({ kind: "manage", profileId, view: { kind: "add" } }),
        },
        replace: true,
      }),
    close: () => show(null, false),
  };
}
