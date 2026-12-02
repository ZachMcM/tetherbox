import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { initialOnboardingState } from "@tetherbox/core/app";
import { LogOutIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";
import { appClient, logout, queryKeys, unwrapJson } from "../../lib/api.ts";
import {
  usePreferences,
  type SendShortcut,
  type ToolCallDisplayMode,
} from "../../lib/preferences.ts";
import { appSettingsQueryOptions } from "../../lib/queries.ts";
import { browserTimezone, useUpdateTimezone } from "../../lib/timezone.ts";
import { OptionSelect, SectionHeader, SettingGroup, SettingRow } from "./shared.tsx";

const TOOL_CALL_DISPLAY_OPTIONS = [
  {
    value: "show-all",
    label: "Show all",
    description: "Show thinking and every tool call inline.",
  },
  {
    value: "hide-successful",
    label: "Hide successful",
    description:
      "Show tool calls while running and hide them once they succeed. Errors stay visible.",
  },
  {
    value: "hide-all",
    label: "Hide all",
    description:
      "Hide tool calls and thinking, showing a working indicator while the assistant runs.",
  },
  {
    value: "zen",
    label: "Zen",
    description: "Show only your messages, interactive cards, errors, and the final reply.",
  },
] as const satisfies readonly {
  value: ToolCallDisplayMode;
  label: string;
  description: string;
}[];

const SHORTCUT_OPTIONS = [
  { value: "enter", label: "Enter" },
  { value: "mod-enter", label: "Cmd+Enter" },
] as const satisfies readonly { value: SendShortcut; label: string }[];

function TimezoneSelect() {
  const settingsQuery = useQuery(appSettingsQueryOptions);
  const updateTimezone = useUpdateTimezone();
  const timezone = settingsQuery.data?.timezone ?? browserTimezone();
  const timezones = Intl.supportedValuesOf("timeZone");
  const options = timezones.includes(timezone) ? timezones : [timezone, ...timezones];

  return (
    <div className="space-y-1">
      <NativeSelect
        aria-label="Timezone"
        className="w-36 sm:w-64"
        value={timezone}
        disabled={updateTimezone.isPending}
        onChange={(event) => updateTimezone.mutate(event.target.value)}
      >
        {options.map((option) => (
          <NativeSelectOption key={option} value={option}>
            {option}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {updateTimezone.error !== null && <FieldError>{updateTimezone.error.message}</FieldError>}
    </div>
  );
}

export function GeneralSection() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { preferences, updatePreferences } = usePreferences();

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.clear();
      void queryClient.invalidateQueries({ queryKey: queryKeys.auth });
      void navigate({ to: "/" });
    },
  });

  const rerunOnboardingMutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.settings.$patch({
          json: { onboarding: initialOnboardingState },
        }),
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.settings, data);
      void navigate({ to: "/onboarding" });
    },
  });
  const activeToolCallDisplay =
    TOOL_CALL_DISPLAY_OPTIONS.find((option) => option.value === preferences.toolCallDisplay) ??
    TOOL_CALL_DISPLAY_OPTIONS[0];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="General"
        description="Configure your timezone, conversations, guided setup, and browser session."
      />

      <SettingGroup title="Time">
        <SettingRow
          title="Timezone"
          description="The assistant and cron jobs without their own timezone use this."
          control={<TimezoneSelect />}
        />
      </SettingGroup>

      <SettingGroup title="Conversations">
        <SettingRow
          title="Tool calls in chat"
          description={activeToolCallDisplay.description}
          control={
            <OptionSelect
              label="Tool calls in chat"
              value={preferences.toolCallDisplay}
              options={TOOL_CALL_DISPLAY_OPTIONS}
              onChange={(toolCallDisplay) => updatePreferences({ toolCallDisplay })}
            />
          }
        />
        <SettingRow
          title="Send message"
          description="Choose which key sends a message in the chat composer."
          control={
            <OptionSelect
              label="Send message shortcut"
              value={preferences.sendShortcut}
              options={SHORTCUT_OPTIONS}
              onChange={(sendShortcut) => updatePreferences({ sendShortcut })}
            />
          }
        />
      </SettingGroup>

      <SettingGroup title="Setup">
        <SettingRow
          title="Guided setup"
          description="Walk through connecting providers, picking a default model, and creating a profile."
          control={
            <Button
              variant="outline"
              size="sm"
              onClick={() => rerunOnboardingMutation.mutate()}
              disabled={rerunOnboardingMutation.isPending}
            >
              <RotateCcwIcon className="size-3.5" />
              <span>Run setup again</span>
            </Button>
          }
        />
      </SettingGroup>
      {rerunOnboardingMutation.error !== null && (
        <FieldError>{rerunOnboardingMutation.error.message}</FieldError>
      )}

      <SettingGroup title="Session">
        <SettingRow
          title="Browser authentication"
          description="Clear this browser's daemon auth cookie."
          control={
            <Button
              variant="destructive-outline"
              size="sm"
              onClick={() => logoutMutation.mutate()}
              disabled={logoutMutation.isPending}
            >
              <LogOutIcon className="size-3.5" />
              <span>Sign out</span>
            </Button>
          }
        />
      </SettingGroup>
    </div>
  );
}
