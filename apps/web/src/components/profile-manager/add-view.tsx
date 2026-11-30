import { useMutation, useQuery } from "@tanstack/react-query";
import type { ProfileDetail, StarterSummary } from "@tetherbox/core/app";
import { CheckCircle2Icon, PlusIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@tetherbox/ui/components/command";
import { FieldError } from "@tetherbox/ui/components/field";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { toast } from "@tetherbox/ui/components/toast";
import { appClient, unwrapJson } from "../../lib/api.ts";
import {
  INTEGRATION_GROUPS,
  integrationHasSetup,
  integrationKey,
  starterGroup,
  starterNeedsConfigToAdd,
  type StarterGroup,
} from "../../lib/integration-readiness.ts";
import { startersQueryOptions } from "../../lib/queries.ts";
import { IntegrationIcon, McpIcon } from "../integration-icons.tsx";
import { useIntegrationSetupState } from "../integration-setup/use-integration-setup-state.ts";
import { useApplyProfileUpdate } from "./use-profile-update.ts";
import type { ManagerView } from "./views.ts";
import { WizardShell } from "./wizard-shell.tsx";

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
  const applyUpdate = useApplyProfileUpdate(profile.id);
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
    mutationFn: async (starter: StarterSummary) =>
      unwrapJson(
        await appClient.profiles[":profileId"].starters[":starterId"].$post({
          param: { profileId: profile.id, starterId: starter.id },
          json: { config: {} },
        }),
      ),
    onSuccess: (data, starter) => {
      applyUpdate(data);

      if (opensWizardAfterAdd(starter)) {
        onOpen(starterView(starter));
      } else {
        toast.add({ type: "success", title: `Added ${starter.name}` });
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

  const isVmReady = (starter: StarterSummary) => {
    const readiness =
      starter.kind === "mcp" ? undefined : readinessByKey.get(integrationKey(starter));

    return readiness !== undefined && readiness.hasVmRequirements && readiness.isVmReady;
  };

  return (
    <WizardShell
      icon={<PlusIcon className="size-4 text-muted-foreground" />}
      title="Add to profile"
      description="Pick a starter to set it up. This profile owns its copy, so the agent can change it."
      onBack={onBack}
      footer={
        <Button type="button" variant="ghost" onClick={onBack}>
          Done
        </Button>
      }
    >
      <Command className="rounded-xl border border-border bg-card">
        <CommandInput placeholder="Search MCP servers, CLIs, modules, and skills…" autoFocus />
        <CommandList className="max-h-[min(50vh,420px)]">
          {startersQuery.isPending ? (
            <div className="flex justify-center py-6">
              <Spinner className="size-4 text-muted-foreground" />
            </div>
          ) : (
            <CommandEmpty>Nothing matches.</CommandEmpty>
          )}
          {STARTER_GROUPS.map(({ group, label }) => {
            const members = available.filter((starter) => starterGroup(starter) === group);

            return (
              members.length > 0 && (
                <CommandGroup key={group} heading={label}>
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
              )
            );
          })}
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
      </Command>
      {startersQuery.error !== null && <FieldError>{startersQuery.error.message}</FieldError>}
      {addMutation.error !== null && <FieldError>{addMutation.error.message}</FieldError>}
    </WizardShell>
  );
}
