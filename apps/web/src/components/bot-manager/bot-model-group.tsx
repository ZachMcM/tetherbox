import { useMutation } from "@tanstack/react-query";
import type { BotDetail } from "@tetherbox/core/app";
import { Button } from "@tetherbox/ui/components/button";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { SettingGroup, SettingRow } from "../settings/shared.tsx";
import { BotIdentityRow } from "./bot-identity-row.tsx";

export function BotModelGroup({
  bot,
  onUpdated,
}: {
  bot: BotDetail;
  onUpdated: (data: { bot: BotDetail }) => void;
}) {
  const botId = bot.id;

  const clearModelOverrideMutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.bots[":botId"].$patch({
          param: { botId },
          json: { model: null },
        }),
      ),
    onSuccess: onUpdated,
  });

  return (
    <SettingGroup title="Bot">
      <BotIdentityRow bot={bot} onSaved={onUpdated} />
      {bot.model !== null && (
        <SettingRow
          title="Pinned model override"
          description={`${bot.model.provider}/${bot.model.id} (${bot.model.auth})`}
          control={
            <Button
              variant="ghost"
              size="xs"
              disabled={clearModelOverrideMutation.isPending}
              onClick={() => clearModelOverrideMutation.mutate()}
            >
              Use default
            </Button>
          }
        />
      )}
    </SettingGroup>
  );
}
