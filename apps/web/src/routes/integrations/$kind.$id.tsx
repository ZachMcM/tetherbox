import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import {
  integrationEntryPath,
  integrationKey,
  integrationRefSchema,
  starterRef,
  type BotIssue,
  type IntegrationConfig,
  type InstalledIntegration,
} from "@tetherbox/core/app";
import { AlertCircleIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@tetherbox/ui/components/alert-dialog";
import { Buddy } from "@tetherbox/ui/components/buddy";
import { Button } from "@tetherbox/ui/components/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@tetherbox/ui/components/empty";
import { FieldError } from "@tetherbox/ui/components/field";
import { toast } from "@tetherbox/ui/components/toast";
import { CenteredSpinner } from "../../components/centered-spinner.tsx";
import { useCliInstallRunner } from "../../components/cli-setup/use-cli-install-runner.ts";
import { InstallStarter } from "../../components/integrations/install-starter.tsx";
import {
  findInstalled,
  InstalledIcon,
  installedName,
  installedRef,
  integrationParams,
  useIntegrationSetupState,
} from "../../components/integrations/installed-integration.tsx";
import { integrationStatusBadge } from "../../components/integrations/integration-status-badge.tsx";
import { IntegrationSwitch } from "../../components/integrations/integration-switch.tsx";
import { IntegrationSetupPanel } from "../../components/integrations/integration-setup.tsx";
import {
  mcpConnectionBadge,
  mcpServerDetail,
  useMcpStarters,
} from "../../components/integrations/mcp-server-info.tsx";
import { useRemoveIntegration } from "../../components/integrations/use-remove-integration.ts";
import { SectionHeader, SettingGroup, SettingRow } from "../../components/settings/shared.tsx";
import {
  integrationsQueryOptions,
  botsQueryOptions,
  startersQueryOptions,
} from "../../lib/queries.ts";
import { LogoTile } from "@tetherbox/ui/components/logo-tile";

const startersPath = "/integrations/starters";

function IntegrationPage() {
  const ref = Route.useLoaderData();
  const { id } = integrationParams(ref);
  const query = useQuery(integrationsQueryOptions);
  const entry = findInstalled(query.data?.integrations ?? [], ref);
  const starters = useQuery(startersQueryOptions);
  const starter = starters.data?.starters.find(
    (item) => integrationKey(starterRef(item)) === integrationKey(ref),
  );

  if (query.isPending) {
    return <CenteredSpinner />;
  }

  if (query.error !== null) {
    return <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>;
  }

  if (entry !== undefined) {
    const entryPath = integrationEntryPath(ref);
    const matchingIssues = query.data.issues.filter(
      (issue) => issue.file.endsWith(`/${entryPath}`) || issue.file.includes(`/${entryPath}/`),
    );

    return (
      <InstalledPage
        key={integrationKey(ref)}
        entry={entry}
        config={query.data.config}
        issues={matchingIssues}
      />
    );
  }

  if (starters.isPending) {
    return <CenteredSpinner />;
  }

  if (starters.error !== null) {
    return <div className="px-4 py-4 text-xs text-destructive">{starters.error.message}</div>;
  }

  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          {starter === undefined ? `No integration named ${id}` : `${starter.name} isn't installed`}
        </EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        {starter === undefined ? (
          <Button variant="outline" nativeButton={false} render={<Link to={startersPath} />}>
            Browse starters
          </Button>
        ) : (
          <InstallStarter starter={starter} />
        )}
      </EmptyContent>
    </Empty>
  );
}

function InstalledPage({
  entry,
  config,
  issues,
}: {
  entry: InstalledIntegration;
  config: IntegrationConfig;
  issues: readonly BotIssue[];
}) {
  const starters = useMcpStarters();
  const name = installedName(entry, starters);
  const setup = useIntegrationSetupState(entry, config);
  const runner = useCliInstallRunner();
  const description =
    entry.kind === "mcp"
      ? `MCP server · ${mcpServerDetail(entry.server)}`
      : `${entry.kind === "skill" ? "Skill" : "Module"} · ${entry.integration.id}`;
  const status =
    setup.kind === "mcp"
      ? mcpConnectionBadge(setup.connection)
      : integrationStatusBadge(setup.integration, setup.readiness, config, runner);

  return (
    <div className="space-y-6">
      <SectionHeader
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <LogoTile>
              <InstalledIcon entry={entry} />
            </LogoTile>
            <span className="break-all">{name}</span>
            {status}
          </span>
        }
        description={description}
      />
      {issues.length > 0 && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Integration issues</AlertTitle>
          <AlertDescription>
            <ul className="list-disc break-all pl-4">
              {issues.map((issue) => (
                <li key={`${issue.file}:${issue.message}`}>
                  <code>{issue.file}</code>: {issue.message}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      <IntegrationSetupPanel setup={setup} config={config} installRunner={runner} />
      <EnabledBots entry={entry} name={name} />
      <RemoveIntegration entry={entry} name={name} />
    </div>
  );
}

function EnabledBots({ entry, name }: { entry: InstalledIntegration; name: string }) {
  const query = useQuery(botsQueryOptions);

  return (
    <SettingGroup
      title="Enabled for"
      description="Bots that load this integration. Turning it off keeps it installed."
    >
      {query.isPending ? (
        <CenteredSpinner />
      ) : query.error !== null ? (
        <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>
      ) : query.data.bots.length === 0 ? (
        <div className="px-4 py-3.5 text-xs text-muted-foreground">No bots yet</div>
      ) : (
        query.data.bots.map((bot) => (
          <SettingRow
            key={bot.id}
            leading={<Buddy {...bot.buddy} size={24} />}
            title={bot.name}
            control={
              <IntegrationSwitch
                entry={entry}
                botId={bot.id}
                label={`Enable ${name} for ${bot.name}`}
              />
            }
          />
        ))
      )}
    </SettingGroup>
  );
}

function RemoveIntegration({ entry, name }: { entry: InstalledIntegration; name: string }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const mutation = useRemoveIntegration(installedRef(entry));
  const description =
    entry.kind === "mcp"
      ? "Deletes its server file and sign-in from this VM."
      : "Deletes its files and saved settings from this VM. Secrets and sign-ins it declares stay stored, and appear under Unused secrets on the Starters page once nothing else declares them.";

  return (
    <SettingGroup title="Remove">
      <SettingRow
        title={`Remove ${name}`}
        description={description}
        control={
          <AlertDialog
            open={open}
            onOpenChange={(next) => {
              if (!mutation.isPending) {
                setOpen(next);
                if (next) {
                  mutation.reset();
                }
              }
            }}
          >
            <AlertDialogTrigger render={<Button variant="destructive-outline" size="sm" />}>
              Remove
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
                <AlertDialogDescription>{description}</AlertDialogDescription>
              </AlertDialogHeader>
              {mutation.error !== null && <FieldError>{mutation.error.message}</FieldError>}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
                <Button
                  variant="destructive"
                  disabled={mutation.isPending}
                  onClick={() =>
                    mutation.mutate(undefined, {
                      onSuccess: () => {
                        toast.add({ type: "success", title: `Removed ${name}` });
                        void navigate({ to: startersPath });
                      },
                    })
                  }
                >
                  Remove
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        }
      />
    </SettingGroup>
  );
}

export const Route = createFileRoute("/integrations/$kind/$id")({
  loader: ({ params: { kind, id } }) => {
    const ref = integrationRefSchema.safeParse(kind === "mcp" ? { kind, name: id } : { kind, id });

    if (!ref.success) {
      throw redirect({ to: startersPath, replace: true });
    }

    return ref.data;
  },
  component: IntegrationPage,
});
