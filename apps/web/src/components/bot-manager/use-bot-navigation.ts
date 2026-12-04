import { useNavigate } from "@tanstack/react-router";
import { botIdSchema, type BotId, type SessionId } from "@tetherbox/core/app";

export function validateBotSearch(search: Record<string, unknown>) {
  const bot = botIdSchema.safeParse(search.manage);

  return {
    ...(bot.success ? { manage: bot.data } : {}),
    ...(search.newBot === true ? { newBot: true } : {}),
  };
}

export function useBotNavigation() {
  const navigate = useNavigate();

  const show = (search: ReturnType<typeof validateBotSearch>, replace: boolean) =>
    void navigate({ to: "/settings/$tab", params: { tab: "bots" }, search, replace });

  return {
    showBots: () => show({}, false),
    openCreate: () => show({ newBot: true }, false),
    closeCreate: () => show({}, true),
    openManager: (bot: BotId) => show({ manage: bot }, false),
    showCreatedBot: (bot: BotId, welcomeSessionId: SessionId | null) =>
      welcomeSessionId === null
        ? show({ manage: bot }, true)
        : void navigate({
            to: "/sessions/$sessionId",
            params: { sessionId: welcomeSessionId },
            replace: true,
          }),
  };
}
