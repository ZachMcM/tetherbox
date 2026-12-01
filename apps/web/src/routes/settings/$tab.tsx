import { createFileRoute, redirect } from "@tanstack/react-router";
import { validateProfileSearch } from "../../components/profile-manager/use-profile-navigation.ts";
import { AppearanceSection } from "../../components/settings/appearance-section.tsx";
import { ArchivedSection } from "../../components/settings/archived-section.tsx";
import { GeneralSection } from "../../components/settings/general-section.tsx";
import { ProfilesSection } from "../../components/settings/profiles-section.tsx";
import { ProvidersSection } from "../../components/settings/providers-section.tsx";
import { parseSettingsTab, type SettingsTab } from "../../components/settings/types.ts";

function SettingsTabPage() {
  const { tab } = Route.useParams();

  switch (tab) {
    case "general":
      return <GeneralSection />;
    case "appearance":
      return <AppearanceSection />;
    case "providers":
      return <ProvidersSection />;
    case "profiles":
      return <ProfilesSection />;
    case "archived":
      return <ArchivedSection />;
    default: {
      const exhaustive: never = tab;

      return exhaustive;
    }
  }
}

export const Route = createFileRoute("/settings/$tab")({
  params: {
    parse: ({ tab }): { tab: SettingsTab } => {
      const parsed = parseSettingsTab(tab);

      if (parsed === undefined) {
        throw redirect({ to: "/settings/$tab", params: { tab: "general" }, replace: true });
      }

      return { tab: parsed };
    },
    stringify: ({ tab }) => ({ tab }),
  },
  validateSearch: validateProfileSearch,
  component: SettingsTabPage,
});
