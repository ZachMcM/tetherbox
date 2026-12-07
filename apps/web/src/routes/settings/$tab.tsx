import { createFileRoute, redirect } from "@tanstack/react-router";
import { validateBotSearch } from "../../components/bot-manager/use-bot-navigation.ts";
import { AppearanceSection } from "../../components/settings/appearance-section.tsx";
import { ArchivedSection } from "../../components/settings/archived-section.tsx";
import { GeneralSection } from "../../components/settings/general-section.tsx";
import { ChannelsSection } from "../../components/channels/channels-section.tsx";
import { BotsSection } from "../../components/settings/bots-section.tsx";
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
    case "bots":
      return <BotsSection />;
    case "channels":
      return <ChannelsSection />;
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
  validateSearch: validateBotSearch,
  component: SettingsTabPage,
});
