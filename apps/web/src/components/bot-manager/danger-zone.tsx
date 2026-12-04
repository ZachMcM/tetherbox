import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { BotDetail } from "@tetherbox/core/app";
import { Trash2Icon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@tetherbox/ui/components/alert-dialog";
import { Button } from "@tetherbox/ui/components/button";
import { FieldError } from "@tetherbox/ui/components/field";
import { appClient, expectOk, queryKeys } from "../../lib/api.ts";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";

export function DangerZone({ bot, onDeleted }: { bot: BotDetail; onDeleted: () => void }) {
  const queryClient = useQueryClient();
  const botId = bot.id;

  const deleteBotMutation = useMutation({
    mutationFn: async () => {
      await expectOk(await appClient.bots[":botId"].$delete({ param: { botId } }));
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bots });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
      queryClient.removeQueries({ queryKey: queryKeys.bot(botId) });
      onDeleted();
    },
  });

  return (
    <>
      <SettingGroup title="Danger zone">
        <SettingRow
          title="Delete bot"
          description="Removes this bot directory, its sessions, poll jobs, and reminders."
          control={
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <Button
                    variant="destructive-outline"
                    size="xs"
                    disabled={deleteBotMutation.isPending}
                  />
                }
              >
                <Trash2Icon className="size-3.5" />
                <span>Delete</span>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete {bot.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently deletes bot <code>{bot.id}</code> and all of its conversations.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => deleteBotMutation.mutate()}
                    disabled={deleteBotMutation.isPending}
                  >
                    {deleteBotMutation.isPending ? "Deleting…" : "Delete bot"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          }
        />
      </SettingGroup>
      {deleteBotMutation.error !== null && (
        <FieldError>{deleteBotMutation.error.message}</FieldError>
      )}
    </>
  );
}
