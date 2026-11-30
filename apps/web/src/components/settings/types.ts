export type SettingsTab =
  | "general"
  | "appearance"
  | "providers"
  | "secrets"
  | "tools"
  | "profiles"
  | "archived";

export const SETTINGS_NAV = [
  { tab: "general", label: "General" },
  { tab: "appearance", label: "Appearance" },
  { tab: "providers", label: "Models & Providers" },
  { tab: "secrets", label: "Secrets" },
  { tab: "tools", label: "CLI tools" },
  { tab: "profiles", label: "Profiles" },
  { tab: "archived", label: "Archived chats" },
] as const;

export function parseSettingsTab(value: unknown): SettingsTab | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  return SETTINGS_NAV.find((item) => item.tab === value)?.tab;
}
