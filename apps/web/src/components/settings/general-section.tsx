import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  DEFAULT_MAX_CONCURRENT_TURNS,
  initialOnboardingState,
  MAX_CONCURRENT_TURNS_LIMIT,
} from "@tetherbox/core/app";
import { LogOutIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { NativeSelect, NativeSelectOption } from "@tetherbox/ui/components/native-select";
import { Switch } from "@tetherbox/ui/components/switch";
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
    description: "Hide tool calls and thinking, showing a working indicator while the bot runs.",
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

const CONCURRENT_TURN_OPTIONS = Array.from(
  { length: MAX_CONCURRENT_TURNS_LIMIT },
  (_, index) => index + 1,
);

function ConcurrentTurnsSettingRow() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(appSettingsQueryOptions);
  const updateConcurrentTurns = useMutation({
    mutationFn: async (maxConcurrentTurns: number) =>
      unwrapJson(await appClient.settings.$patch({ json: { maxConcurrentTurns } })),
    onSuccess: (data) => queryClient.setQueryData(queryKeys.settings, data),
  });
  const value = settingsQuery.data?.maxConcurrentTurns ?? DEFAULT_MAX_CONCURRENT_TURNS;

  return (
    <SettingRow
      title="Concurrent turns"
      description="How many turns can run at once across all bots. Extra turns wait in a queue."
      control={
        <div className="flex flex-col items-end gap-1">
          <NativeSelect
            aria-label="Concurrent turns"
            className="w-20"
            value={String(value)}
            disabled={settingsQuery.data === undefined || updateConcurrentTurns.isPending}
            onChange={(event) => updateConcurrentTurns.mutate(Number(event.target.value))}
          >
            {CONCURRENT_TURN_OPTIONS.map((option) => (
              <NativeSelectOption key={option} value={String(option)}>
                {option}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {updateConcurrentTurns.error !== null && (
            <FieldError>{updateConcurrentTurns.error.message}</FieldError>
          )}
        </div>
      }
    />
  );
}

function telemetryDescription(disabledReason: "env" | "unconfigured" | null | undefined): string {
  switch (disabledReason) {
    case "env":
      return "Disabled by environment variable (TETHERBOX_TELEMETRY or DO_NOT_TRACK).";
    case "unconfigured":
      return "Telemetry is not configured on this daemon.";
    default:
      return "Send anonymous daily heartbeats and turn summaries (model, trigger, status, and built-in starter IDs). Never includes prompts, transcripts, bot names, or custom integration names.";
  }
}

function PrivacySettingRow() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery(appSettingsQueryOptions);
  const updateTelemetry = useMutation({
    mutationFn: async (telemetryEnabled: boolean) =>
      unwrapJson(await appClient.settings.$patch({ json: { telemetryEnabled } })),
    onSuccess: (data) => queryClient.setQueryData(queryKeys.settings, data),
  });
  const disabledReason = settingsQuery.data?.telemetryDisabledReason;
  const checked = disabledReason === null && (settingsQuery.data?.telemetryEnabled ?? false);

  return (
    <SettingRow
      title="Anonymous usage data"
      description={telemetryDescription(disabledReason)}
      control={
        <div className="flex flex-col items-end gap-1">
          <Switch
            aria-label="Anonymous usage data"
            checked={checked}
            disabled={
              settingsQuery.data === undefined ||
              disabledReason !== null ||
              updateTelemetry.isPending
            }
            onCheckedChange={(telemetryEnabled) => updateTelemetry.mutate(telemetryEnabled)}
          />
          {updateTelemetry.error !== null && (
            <FieldError>{updateTelemetry.error.message}</FieldError>
          )}
        </div>
      }
    />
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
        description="Configure your timezone, conversations, guided setup, privacy, and browser session."
      />

      <SettingGroup title="Time">
        <SettingRow
          title="Timezone"
          description="Bots and cron jobs without their own timezone use this."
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
        <ConcurrentTurnsSettingRow />
      </SettingGroup>

      <SettingGroup title="Setup">
        <SettingRow
          title="Guided setup"
          description="Walk through connecting providers, picking a default model, and creating a bot."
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

      <SettingGroup title="Privacy">
        <PrivacySettingRow />
      </SettingGroup>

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
