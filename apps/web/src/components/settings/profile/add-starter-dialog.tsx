import type { StarterSummary } from "@tetherbox/core/app";
import { PlusIcon } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@tetherbox/ui/components/command";
import { IntegrationIcon } from "../../integration-icons.tsx";

export function AddStarterDialog<T extends StarterSummary>({
  open,
  onOpenChange,
  title,
  starters,
  onSelect,
  other,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  starters: readonly T[];
  onSelect: (starter: T) => void;
  other?: { label: string; onSelect: () => void };
}) {
  const close = () => onOpenChange(false);

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description="Add a Tetherbox starter. This profile owns its copy, so the agent can change it."
    >
      <Command>
        <CommandInput placeholder="Search starters…" />
        <CommandList>
          <CommandEmpty>No starters left to add.</CommandEmpty>
          {starters.length > 0 && (
            <CommandGroup heading="Starters">
              {starters.map((starter) => (
                <CommandItem
                  key={starter.id}
                  value={`${starter.id} ${starter.name}`}
                  onSelect={() => {
                    close();
                    onSelect(starter);
                  }}
                >
                  <IntegrationIcon integration={starter} />
                  <span className="truncate">{starter.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {other !== undefined && (
            <CommandGroup heading="Other">
              <CommandItem
                value={other.label}
                onSelect={() => {
                  close();
                  other.onSelect();
                }}
              >
                <PlusIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span>{other.label}</span>
              </CommandItem>
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
