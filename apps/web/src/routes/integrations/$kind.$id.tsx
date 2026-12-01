import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import {
  integrationKey,
  integrationRefSchema,
  type IntegrationConfig,
  type InstalledIntegration,
} from "@tetherbox/core/app";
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
import { McpConnectForm, useMcpDisconnect } from "../../components/auth-setup/mcp-connect-form.tsx";
import { CenteredSpinner } from "../../components/centered-spinner.tsx";
import { useCliInstallRunner } from "../../components/cli-setup/use-cli-install-runner.ts";
import { InstallStarter } from "../../components/integrations/install-starter.tsx";
import {
  findInstalled,
  InstalledIcon,
  installedName,
  installedRef,
  integrationParams,
  starterRef,
  useIntegrationNeedsSetup,
} from "../../components/integrations/installed-integration.tsx";
import { integrationStatusBadge } from "../../components/integrations/integration-status-badge.tsx";
import { IntegrationSwitch } from "../../components/integrations/integration-switch.tsx";
import { IntegrationWizard } from "../../components/integrations/integration-wizard.tsx";
import {
  mcpConnectionBadge,
  mcpServerDetail,
  useMcpStarters,
} from "../../components/integrations/mcp-server-info.tsx";
import { SectionHeader, SettingGroup, SettingRow } from "../../components/settings/shared.tsx";
import { appClient, unwrapJson } from "../../lib/api.ts";
import { integrationKindLabel } from "../../lib/integration-readiness.ts";
import {
  integrationsQueryOptions,
  invalidateCredentialQueries,
  invalidateIntegrations,
  profilesQueryOptions,
  startersQueryOptions,
} from "../../lib/queries.ts";

const startersPath = "/integrations/starters";

function IntegrationPage() {
  const ref = Route.useLoaderData();
  const { id } = integrationParams(ref);
  const query = useQuery(integrationsQueryOptions);
  const entry = findInstalled(query.data?.integrations ?? [], ref);
  const starters = useQuery({ ...startersQueryOptions, enabled: entry === undefined });
  const starter = starters.data?.starters.find(
    (item) => integrationKey(starterRef(item)) === integrationKey(ref),
  );

  if (query.isPending) return <CenteredSpinner />;
  if (query.error !== null)
    return <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>;
  if (entry !== undefined)
    return <InstalledPage key={integrationKey(ref)} entry={entry} config={query.data.config} />;
  if (starters.isPending) return <CenteredSpinner />;
  if (starters.error !== null)
    return <div className="px-4 py-4 text-xs text-destructive">{starters.error.message}</div>;

  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          {starter === undefined ? `No integration named ${id}` : `${starter.name} isn't installed`}
        </EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        {starter === undefined ? (
          <Button nativeButton={false} render={<Link to={startersPath} />}>
            Browse starters
          </Button>
        ) : (
          <InstallStarter starter={starter} primary />
        )}
      </EmptyContent>
    </Empty>
  );
}

function InstalledPage({
  entry,
  config,
}: {
  entry: InstalledIntegration;
  config: IntegrationConfig;
}) {
  const starters = useMcpStarters();
  const name = installedName(entry, starters);
  const setup = useIntegrationNeedsSetup(entry, config);
  const runner = useCliInstallRunner();
  const isMcp = entry.kind === "mcp";
  const note = isMcp
    ? starters.find(
        (starter) =>
          starter.id === entry.name &&
          (starter.url.kind === "prompt" || starter.url.url === entry.server.url),
      )?.setupNote
    : entry.integration.setupNote;
  const status =
    isMcp && "connection" in setup
      ? mcpConnectionBadge(setup.connection)
      : !isMcp && "readiness" in setup
        ? integrationStatusBadge(entry.integration, setup.readiness, config, runner)
        : null;

  return (
    <div className="space-y-6">
      <SectionHeader
        title={
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <InstalledIcon entry={entry} className="size-5" />
            <span className="break-all">{name}</span>
            {status}
          </span>
        }
        description={
          isMcp
            ? `MCP server · ${mcpServerDetail(entry.server)}`
            : `${integrationKindLabel(entry.integration)} · ${entry.integration.id}`
        }
      />
      {note !== undefined && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{note}</p>
      )}
      {isMcp && "connection" in setup ? (
        <SettingGroup title="Connection">
          {setup.connection.loaded ? (
            setup.connection.connected && setup.connection.secretKey !== undefined ? (
              <DisconnectMcp entry={entry} secretKey={setup.connection.secretKey} />
            ) : (
              <div className="px-4 py-3.5">
                <McpConnectForm name={entry.name} server={entry.server} />
              </div>
            )
          ) : setup.connection.error ? (
            <div className="px-4 py-4 text-xs text-destructive">
              {setup.connection.error.message}
            </div>
          ) : (
            <CenteredSpinner />
          )}
        </SettingGroup>
      ) : !isMcp && "readiness" in setup ? (
        <IntegrationWizard
          integration={entry.integration}
          config={config}
          readiness={setup.readiness}
          error={setup.error ?? null}
          installRunner={runner}
        />
      ) : null}
      <EnabledProfiles entry={entry} name={name} />
      <RemoveIntegration entry={entry} name={name} />
    </div>
  );
}

function DisconnectMcp({
  entry,
  secretKey,
}: {
  entry: Parameters<typeof useMcpDisconnect>[0];
  secretKey: Parameters<typeof useMcpDisconnect>[1];
}) {
  const mutation = useMcpDisconnect(entry, secretKey);

  return (
    <div>
      <SettingRow
        title="Connected"
        control={
          <Button
            size="sm"
            variant="destructive-outline"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            Disconnect
          </Button>
        }
      />
      {mutation.error !== null && (
        <FieldError className="px-4 pb-3.5">{mutation.error.message}</FieldError>
      )}
    </div>
  );
}

function EnabledProfiles({ entry, name }: { entry: InstalledIntegration; name: string }) {
  const query = useQuery(profilesQueryOptions);

  return (
    <SettingGroup
      title="Enabled in"
      description="Profiles that load this integration. Turning it off keeps it installed."
    >
      {query.isPending ? (
        <CenteredSpinner />
      ) : query.error !== null ? (
        <div className="px-4 py-4 text-xs text-destructive">{query.error.message}</div>
      ) : query.data.profiles.length === 0 ? (
        <div className="px-4 py-3.5 text-xs text-muted-foreground">No profiles yet</div>
      ) : (
        query.data.profiles.map((profile) => (
          <SettingRow
            key={profile.id}
            leading={<Buddy {...profile.buddy} size={24} />}
            title={profile.name}
            control={
              <IntegrationSwitch
                entry={entry}
                profileId={profile.id}
                label={`Enable ${name} in ${profile.name}`}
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
  const client = useQueryClient();
  const { kind, id } = integrationParams(installedRef(entry));
  const description =
    kind === "mcp"
      ? "Deletes its server file and sign-in from this VM."
      : "Deletes its files and saved settings from this VM. Secrets and sign-ins it uses stay in Credentials.";
  const mutation = useMutation({
    mutationFn: async () =>
      unwrapJson(
        await appClient.integrations[":kind"][":name"].$delete({ param: { kind, name: id } }),
      ),
    onSuccess: () => {
      invalidateIntegrations(client);
      if (kind === "mcp") invalidateCredentialQueries(client);
      toast.add({ type: "success", title: `Removed ${name}` });
      void navigate({ to: startersPath });
    },
  });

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
                if (next) mutation.reset();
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
                  onClick={() => mutation.mutate()}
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

    if (!ref.success) throw redirect({ to: startersPath, replace: true });

    return ref.data;
  },
  component: IntegrationPage,
});
