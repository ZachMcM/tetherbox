import { createFileRoute } from "@tanstack/react-router";
import { profileIdSchema, type ProfileId } from "@tetherbox/core/app";
import { OnboardingScreen } from "../components/onboarding-screen.tsx";

interface OnboardingSearch {
  profile?: ProfileId;
}

export const Route = createFileRoute("/onboarding")({
  validateSearch: (search: Record<string, unknown>): OnboardingSearch => {
    const profile = profileIdSchema.safeParse(search.profile);

    return profile.success ? { profile: profile.data } : {};
  },
  component: OnboardingScreen,
});
