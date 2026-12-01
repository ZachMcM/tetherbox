import { useNavigate } from "@tanstack/react-router";
import type { ProfileId } from "@tetherbox/core/app";
import {
  HOME_VIEW,
  manageSearch,
  withoutProfileSearch,
  type ManagerView,
  type ProfileSearch,
} from "./views.ts";

export function useProfileNavigation() {
  const navigate = useNavigate();

  const show = (profileSearch: ProfileSearch, replace: boolean) =>
    void navigate({
      to: ".",
      search: (prev) => ({ ...withoutProfileSearch(prev), settings: "profiles", ...profileSearch }),
      replace,
    });

  return {
    showProfiles: () => show({}, false),
    openCreate: () => show({ newProfile: true }, false),
    closeCreate: () => show({}, true),
    openManager: (profileId: ProfileId) =>
      show(manageSearch({ profileId, view: HOME_VIEW }), false),
    showView: (profileId: ProfileId, view: ManagerView) =>
      show(manageSearch({ profileId, view }), true),
    showCreatedProfile: (profileId: ProfileId) =>
      show(manageSearch({ profileId, view: { kind: "add" } }), true),
  };
}
