import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { BotDetail } from "@tetherbox/core/app";
import { ClockIcon, PlusIcon } from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { appClient, queryKeys, unwrapJson } from "../../lib/api.ts";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";

const ADD_AUTOMATION_PROMPT =
  "Help me set up a new automation (cron job, reminder, or poll job) for this bot: ";

export function AutomationGroup({ bot }: { bot: BotDetail }) {
  const queryClient = useQueryClient();
  const botId = bot.id;

  const cancelPollMutation = useMutation({
    mutationFn: async (name: string) =>
      unwrapJson(
        await appClient.bots[":botId"]["poll-jobs"][":name"].$delete({
          param: { botId, name },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bot(botId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bots });
    },
  });

  const cancelReminderMutation = useMutation({
    mutationFn: async (name: string) =>
      unwrapJson(
        await appClient.bots[":botId"].reminders[":name"].$delete({
          param: { botId, name },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bot(botId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bots });
    },
  });

  const hasAutomation = bot.cron.length > 0 || bot.pollJobs.length > 0 || bot.reminders.length > 0;

  const addAutomationButton = (
    <Button
      size="sm"
      variant="outline"
      nativeButton={false}
      render={<Link to="/" search={{ bot: botId, prompt: ADD_AUTOMATION_PROMPT }} />}
    >
      <PlusIcon data-icon="inline-start" />
      <span>Add automation</span>
    </Button>
  );

  const empty = !hasAutomation ? (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ClockIcon />
        </EmptyMedia>
        <EmptyTitle>No automation configured</EmptyTitle>
        <EmptyDescription>
          Ask the assistant to schedule a cron job, reminder, or poll job.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{addAutomationButton}</EmptyContent>
    </Empty>
  ) : undefined;

  return (
    <SettingGroup title="Automation" action={addAutomationButton} empty={empty}>
      {bot.cron.length > 0 && (
        <SettingRow
          title="Cron jobs"
          description={bot.cron.map(({ name, job }) => `${name} (${job.schedule})`).join(", ")}
          control={<Badge variant="attribute">{bot.cron.length}</Badge>}
        />
      )}
      {bot.pollJobs.map((job) => (
        <SettingRow
          key={`poll-${job.name}`}
          title={`Poll: ${job.name}`}
          description={`Every ${job.job.intervalSeconds}s`}
          control={
            <Button
              variant="destructive-outline"
              size="xs"
              disabled={cancelPollMutation.isPending}
              onClick={() => cancelPollMutation.mutate(job.name)}
            >
              Cancel
            </Button>
          }
        />
      ))}
      {bot.reminders.map((reminder) => (
        <SettingRow
          key={`reminder-${reminder.name}`}
          title={`Reminder: ${reminder.name}`}
          description={`Due ${new Date(reminder.fireAt).toLocaleString()}`}
          control={
            <Button
              variant="destructive-outline"
              size="xs"
              disabled={cancelReminderMutation.isPending}
              onClick={() => cancelReminderMutation.mutate(reminder.name)}
            >
              Cancel
            </Button>
          }
        />
      ))}
    </SettingGroup>
  );
}
