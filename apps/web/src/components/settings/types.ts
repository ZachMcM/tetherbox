import {
  ArchiveIcon,
  BotIcon,
  MessageCircleIcon,
  PaletteIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  type LucideIcon,
} from "lucide-react";

export type SettingsTab = "general" | "appearance" | "providers" | "bots" | "channels" | "archived";

export const SETTINGS_NAV = [
  { tab: "general", label: "General", Icon: SlidersHorizontalIcon },
  { tab: "appearance", label: "Appearance", Icon: PaletteIcon },
  { tab: "providers", label: "Models & Providers", Icon: SparklesIcon },
  { tab: "bots", label: "Bots", Icon: BotIcon },
  { tab: "channels", label: "Channels", Icon: MessageCircleIcon },
  { tab: "archived", label: "Archived chats", Icon: ArchiveIcon },
] as const satisfies readonly { tab: SettingsTab; label: string; Icon: LucideIcon }[];

export function parseSettingsTab(value: unknown): SettingsTab | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  return SETTINGS_NAV.find((item) => item.tab === value)?.tab;
}

export function settingsTabLabel(tab: SettingsTab): string {
  return SETTINGS_NAV.find((item) => item.tab === tab)?.label ?? tab;
}
