import { useNavigate } from "@tanstack/react-router";
import type { SettingsTab } from "./types.ts";

export function useOpenSettings() {
  const navigate = useNavigate();

  return (tab: SettingsTab) => void navigate({ to: "/settings/$tab", params: { tab } });
}
