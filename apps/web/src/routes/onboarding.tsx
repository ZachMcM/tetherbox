import { createFileRoute } from "@tanstack/react-router";
import { OnboardingScreen } from "../components/onboarding-screen.tsx";
import { validateProfileSearch } from "../components/profile-manager/views.ts";

export const Route = createFileRoute("/onboarding")({
  validateSearch: validateProfileSearch,
  component: OnboardingScreen,
});
