import { useNavigate } from "@tanstack/react-router";
import { profileIdSchema, type ProfileId, type SessionId } from "@tetherbox/core/app";

export function validateProfileSearch(search: Record<string, unknown>) {
  const profile = profileIdSchema.safeParse(search.manage);

  return {
    ...(profile.success ? { manage: profile.data } : {}),
    ...(search.newProfile === true ? { newProfile: true } : {}),
  };
}

export function useProfileNavigation() {
  const navigate = useNavigate();

  const show = (search: ReturnType<typeof validateProfileSearch>, replace: boolean) =>
    void navigate({ to: "/settings/$tab", params: { tab: "profiles" }, search, replace });

  return {
    showProfiles: () => show({}, false),
    openCreate: () => show({ newProfile: true }, false),
    closeCreate: () => show({}, true),
    openManager: (profile: ProfileId) => show({ manage: profile }, false),
    showCreatedProfile: (profile: ProfileId, welcomeSessionId: SessionId | null) =>
      welcomeSessionId === null
        ? show({ manage: profile }, true)
        : void navigate({
            to: "/sessions/$sessionId",
            params: { sessionId: welcomeSessionId },
            replace: true,
          }),
  };
}
