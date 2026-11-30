import { Fragment } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ProfileDetail, StarterSummary } from "@tetherbox/core/app";
import { CheckCircle2Icon, PlusIcon } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@tetherbox/ui/components/command";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { toast } from "@tetherbox/ui/components/toast";
import {
  INTEGRATION_GROUPS,
  integrationHasSetup,
  integrationKey,
  starterGroup,
  starterNeedsConfigToAdd,
  type StarterGroup,
} from "../../lib/integration-readiness.ts";
import { addStarter, startersQueryOptions } from "../../lib/queries.ts";
import { IntegrationIcon, McpIcon } from "../integration-icons.tsx";
import { useIntegrationSetupState } from "../integration-setup/use-integration-setup-state.ts";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import type { ManagerView } from "./views.ts";
import { CenteredSpinner, WizardShell } from "./wizard-shell.tsx";

const STARTER_GROUPS: readonly { group: StarterGroup; label: string }[] = [
  { group: "mcp", label: "MCP servers" },
  ...INTEGRATION_GROUPS,
];

function starterView(starter: StarterSummary): ManagerView {
  return starter.kind === "mcp"
    ? { kind: "mcp", name: starter.id }
    : { kind: "integration", integrationKind: starter.kind, id: starter.id };
}

function opensWizardAfterAdd(starter: StarterSummary): boolean {
  return starter.kind === "mcp" || integrationHasSetup(starter);
}

export function AddView({
  profile,
  onOpen,
  onBack,
}: {
  profile: ProfileDetail;
  onOpen: (view: ManagerView) => void;
  onBack: () => void;
}) {
  return (
    <WizardShell
      icon={<PlusIcon className="size-4 text-muted-foreground" />}
      title="Add to profile"
      description="Pick a starter to set it up. This profile owns its copy, so the agent can change it."
      onBack={onBack}
    >
      <StarterPicker
        profile={profile}
        onOpen={onOpen}
        className="rounded-xl border border-border bg-card"
        listClassName="max-h-[min(40vh,360px)]"
      />
    </WizardShell>
  );
}

export function StarterPickerDialog({
  profile,
  open,
  onOpenChange,
  onOpen,
}: {
  profile: ProfileDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpen: (view: ManagerView) => void;
}) {
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add an integration"
      description="Search MCP servers, CLIs, modules, and skills"
      className="sm:max-w-xl"
    >
      <StarterPicker
        profile={profile}
        onOpen={(view) => {
          onOpenChange(false);
          onOpen(view);
        }}
        onAdded={() => onOpenChange(false)}
        listClassName="max-h-[min(60vh,420px)]"
      />
    </CommandDialog>
  );
}

function StarterPicker({
  profile,
  onOpen,
  onAdded,
  className,
  listClassName,
}: {
  profile: ProfileDetail;
  onOpen: (view: ManagerView) => void;
  onAdded?: () => void;
  className?: string;
  listClassName?: string;
}) {
  const applyUpdate = useApplyProfileUpdate();
  const startersQuery = useQuery(startersQueryOptions);
  const ownedKeys = new Set([
    ...profile.integrations.map(integrationKey),
    ...profile.mcpServers.map((entry) => entry.name),
  ]);
  const available = (startersQuery.data?.starters ?? []).filter((starter) =>
    starter.kind === "mcp" ? !ownedKeys.has(starter.id) : !ownedKeys.has(integrationKey(starter)),
  );
  const { readinessByKey } = useIntegrationSetupState({
    profileId: profile.id,
    integrations: available.flatMap((starter) => (starter.kind === "mcp" ? [] : [starter])),
  });

  const addMutation = useMutation({
    mutationFn: (starter: StarterSummary) =>
      addStarter({ profileId: profile.id, starterId: starter.id, config: {} }),
    onSuccess: (data, starter) => {
      applyUpdate(data);

      if (opensWizardAfterAdd(starter)) {
        onOpen(starterView(starter));
      } else {
        toast.add({ type: "success", title: `Added ${starter.name}` });
        onAdded?.();
      }
    },
  });

  const pick = (starter: StarterSummary) => {
    if (starterNeedsConfigToAdd(starter)) {
      onOpen(starterView(starter));
    } else {
      addMutation.mutate(starter);
    }
  };

  const error = startersQuery.error ?? addMutation.error;
  const groups = STARTER_GROUPS.map(({ group, label }) => ({
    group,
    label,
    members: available.filter((starter) => starterGroup(starter) === group),
  })).filter(({ members }) => members.length > 0);

  const isVmReady = (starter: StarterSummary) => {
    const readiness =
      starter.kind === "mcp" ? undefined : readinessByKey.get(integrationKey(starter));

    return readiness !== undefined && readiness.hasVmRequirements && readiness.isVmReady;
  };

  return (
    <Command className={className}>
      <CommandInput placeholder="Search MCP servers, CLIs, modules, and skills…" autoFocus />
      <CommandList className={listClassName}>
        {startersQuery.isPending ? (
          <CenteredSpinner />
        ) : (
          <CommandEmpty>Nothing matches.</CommandEmpty>
        )}
        {groups.map(({ group, label, members }, index) => (
          <Fragment key={group}>
            {index > 0 && <CommandSeparator />}
            <CommandGroup heading={label}>
              {members.map((starter) => (
                <CommandItem
                  key={`${starter.kind}/${starter.id}`}
                  value={`${starter.kind} ${starter.id} ${starter.name}`}
                  disabled={addMutation.isPending}
                  onSelect={() => pick(starter)}
                >
                  <IntegrationIcon integration={starter} />
                  <span className="min-w-0 flex-1 truncate">{starter.name}</span>
                  {addMutation.isPending && addMutation.variables.id === starter.id ? (
                    <Spinner className="size-3.5 text-muted-foreground" />
                  ) : (
                    isVmReady(starter) && (
                      <CheckCircle2Icon
                        className="size-3.5 text-emerald-600 dark:text-emerald-400"
                        aria-label="Ready on this VM"
                      />
                    )
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </Fragment>
        ))}
        {groups.length > 0 && <CommandSeparator />}
        <CommandGroup heading="Other">
          <CommandItem
            value="Any remote MCP server"
            onSelect={() => onOpen({ kind: "custom-mcp" })}
          >
            <McpIcon className="size-4 shrink-0 text-muted-foreground" />
            <span>Any remote MCP server</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
      {error !== null && <FieldError className="px-2 pb-2">{error.message}</FieldError>}
    </Command>
  );
}
