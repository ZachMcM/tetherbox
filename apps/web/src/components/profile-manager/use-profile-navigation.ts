import { useNavigate } from "@tanstack/react-router";
import type { ProfileId } from "@tetherbox/core/app";
import { HOME_VIEW, manageSearch, type ManagerView, type ProfileSearch } from "./views.ts";

export function useProfileNavigation() {
  const navigate = useNavigate();

  const show = (search: ProfileSearch, replace: boolean) =>
    void navigate({ to: "/settings/$tab", params: { tab: "profiles" }, search, replace });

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
