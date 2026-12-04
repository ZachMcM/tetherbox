import { useQueryClient } from "@tanstack/react-query";
import type { BotDetail } from "@tetherbox/core/app";
import { queryKeys } from "../../lib/api.ts";

export function useApplyBotUpdate() {
  const queryClient = useQueryClient();

  return (data: { bot: BotDetail }) => {
    queryClient.setQueryData(queryKeys.bot(data.bot.id), data);
    void queryClient.invalidateQueries({ queryKey: queryKeys.bots });
  };
}
