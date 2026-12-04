import { useQuery } from "@tanstack/react-query";
import type { BotId } from "@tetherbox/core/app";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { botDetailQueryOptions } from "../../lib/queries.ts";
import { CenteredSpinner } from "../centered-spinner.tsx";
import { SectionHeader } from "../settings/shared.tsx";
import { BotIntegrationsGroup } from "../integrations/bot-integrations-group.tsx";
import { AutomationGroup } from "./automation-group.tsx";
import { DangerZone } from "./danger-zone.tsx";
import { BotModelGroup } from "./bot-model-group.tsx";
import { useApplyBotUpdate } from "./use-bot-update.ts";
import { WebhooksGroup } from "./webhooks-group.tsx";

export function SettingsManagerHome({
  botId,
  onBack,
  onDeleted,
}: {
  botId: BotId;
  onBack: () => void;
  onDeleted: () => void;
}) {
  const query = useQuery(botDetailQueryOptions(botId));
  const applyUpdate = useApplyBotUpdate();

  if (query.isPending) {
    return <CenteredSpinner />;
  }

  if (query.error !== null) {
    return <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>;
  }

  const { bot } = query.data;

  return (
    <div className="space-y-6">
      <SectionHeader
        onBack={onBack}
        title={
          <span className="flex min-w-0 items-center gap-3">
            <Buddy {...bot.buddy} size={32} />
            <span className="truncate">{bot.name}</span>
          </span>
        }
        description={`Bot ID: ${bot.id}`}
      />

      {bot.issues.length > 0 && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Bot validation issues</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {bot.issues.map((issue) => (
                <li key={`${issue.file}:${issue.message}`}>
                  <code>{issue.file}</code>: {issue.message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <BotModelGroup bot={bot} onUpdated={applyUpdate} />

      <BotIntegrationsGroup botId={bot.id} />
      <AutomationGroup bot={bot} />
      <WebhooksGroup bot={bot} />
      <DangerZone bot={bot} onDeleted={onDeleted} />
    </div>
  );
}
