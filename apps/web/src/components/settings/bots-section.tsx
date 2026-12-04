import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { BotIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";
import { botsQueryOptions } from "../../lib/queries.ts";
import { BotForm } from "../bot-form.tsx";
import { SettingsManagerHome } from "../bot-manager/bot-manager.tsx";
import { useBotNavigation } from "../bot-manager/use-bot-navigation.ts";
import { SectionHeader, SettingGroup } from "./shared.tsx";
import { CenteredSpinner } from "../centered-spinner.tsx";

const settingsTabRoute = getRouteApi("/settings/$tab");

export function BotsSection() {
  const botNav = useBotNavigation();
  const botId = settingsTabRoute.useSearch({ select: (search) => search.manage });
  const creating = settingsTabRoute.useSearch({ select: (search) => search.newBot === true });

  return (
    <>
      {botId === undefined ? (
        <BotList />
      ) : (
        <SettingsManagerHome
          key={botId}
          botId={botId}
          onBack={botNav.showBots}
          onDeleted={botNav.showBots}
        />
      )}
      <ResponsiveDialog
        open={creating}
        onOpenChange={(open) => {
          if (!open) {
            botNav.closeCreate();
          }
        }}
      >
        <ResponsiveDialogContent dialogClassName="flex max-h-[85vh] flex-col sm:max-w-md">
          <BotForm
            idPrefix="create-bot"
            title="New bot"
            mode={{ kind: "create" }}
            secondaryAction={
              <Button type="button" variant="outline" onClick={botNav.closeCreate}>
                Cancel
              </Button>
            }
            renderHeader={({ title, description }) => (
              <ResponsiveDialogHeader>
                <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
                <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
              </ResponsiveDialogHeader>
            )}
            renderFooter={(actions) => <ResponsiveDialogFooter>{actions}</ResponsiveDialogFooter>}
            onSaved={botNav.showCreatedBot}
          />
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}

function BotList() {
  const botNav = useBotNavigation();
  const botsQuery = useQuery(botsQueryOptions);
  const bots = botsQuery.data?.bots ?? [];

  let content = (
    <>
      {bots.map((bot) => (
        <button
          key={bot.id}
          type="button"
          onClick={() => botNav.openManager(bot.id)}
          className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
        >
          <Buddy {...bot.buddy} size={30} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{bot.name}</div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {bot.id} · {bot.integrationCount} integrations
            </div>
          </div>
          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </>
  );

  if (botsQuery.isPending) {
    content = <CenteredSpinner />;
  } else if (botsQuery.error !== null) {
    content = <div className="px-4 py-4 text-xs text-destructive">{botsQuery.error.message}</div>;
  }

  const newBotButton = (variant: "default" | "outline") => (
    <Button size="sm" variant={variant} onClick={botNav.openCreate}>
      <PlusIcon data-icon="inline-start" />
      <span>New bot</span>
    </Button>
  );
  const empty =
    botsQuery.isSuccess && bots.length === 0 ? (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BotIcon />
          </EmptyMedia>
          <EmptyTitle>No bots yet</EmptyTitle>
          <EmptyDescription>Each bot keeps its own memory and conversations.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{newBotButton("outline")}</EmptyContent>
      </Empty>
    ) : undefined;

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Bots"
        description="Each bot has its own memory, cron jobs, and sessions, and chooses which integrations it loads."
      />
      <SettingGroup title="All bots" action={newBotButton("default")} empty={empty}>
        {content}
      </SettingGroup>
    </div>
  );
}
