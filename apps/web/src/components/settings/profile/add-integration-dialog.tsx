import type { IntegrationSummary, ProfileId } from "@tetherbox/core/app";
import { Buddy } from "@tetherbox/ui/components/buddy";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@tetherbox/ui/components/command";
import { useProfileSummary } from "../../../lib/queries.ts";
import { IntegrationIcon } from "../../integration-icons.tsx";

function IntegrationItem({
  integration,
  onSelect,
}: {
  integration: IntegrationSummary;
  onSelect: (integration: IntegrationSummary) => void;
}) {
  return (
    <CommandItem
      value={`${integration.catalogId} ${integration.name}`}
      onSelect={() => onSelect(integration)}
    >
      <IntegrationIcon integration={integration} />
      <span className="truncate">{integration.name}</span>
      <CommandShortcut className="tracking-normal">
        {integration.kind === "module" ? "Module" : "Skill"}
      </CommandShortcut>
    </CommandItem>
  );
}

function SourceProfileHeading({ profileId }: { profileId: ProfileId }) {
  const profile = useProfileSummary(profileId);

  return (
    <span className="flex items-center gap-1.5">
      {profile !== undefined && <Buddy {...profile.buddy} size={16} />}
      {profile?.name ?? profileId}
    </span>
  );
}

export function AddIntegrationDialog({
  open,
  onOpenChange,
  candidates,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: readonly IntegrationSummary[];
  onSelect: (integration: IntegrationSummary) => void;
}) {
  const builtins = candidates.filter((integration) => integration.source.kind === "builtin");
  const bySourceProfile = new Map<ProfileId, IntegrationSummary[]>();

  for (const integration of candidates) {
    if (integration.source.kind === "agent") {
      bySourceProfile.set(integration.source.profileId, [
        ...(bySourceProfile.get(integration.source.profileId) ?? []),
        integration,
      ]);
    }
  }

  const select = (integration: IntegrationSummary) => {
    onOpenChange(false);
    onSelect(integration);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add integration"
      description="Copy a built-in integration or one written in another profile."
    >
      <Command>
        <CommandInput placeholder="Search integrations…" />
        <CommandList>
          <CommandEmpty>No integrations to add.</CommandEmpty>
          {builtins.length > 0 && (
            <CommandGroup heading="Built-in">
              {builtins.map((integration) => (
                <IntegrationItem
                  key={integration.catalogId}
                  integration={integration}
                  onSelect={select}
                />
              ))}
            </CommandGroup>
          )}
          {[...bySourceProfile].map(([profileId, integrations]) => (
            <CommandGroup key={profileId} heading={<SourceProfileHeading profileId={profileId} />}>
              {integrations.map((integration) => (
                <IntegrationItem
                  key={integration.catalogId}
                  integration={integration}
                  onSelect={select}
                />
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
