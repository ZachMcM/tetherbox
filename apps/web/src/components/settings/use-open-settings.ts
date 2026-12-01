import { useNavigate } from "@tanstack/react-router";
import { withoutProfileSearch } from "../profile-manager/views.ts";
import type { SettingsTab } from "./types.ts";

export function useOpenSettings() {
  const navigate = useNavigate();

  return (tab: SettingsTab) =>
    void navigate({
      to: ".",
      search: (prev) => ({ ...withoutProfileSearch(prev), settings: tab }),
    });
}
