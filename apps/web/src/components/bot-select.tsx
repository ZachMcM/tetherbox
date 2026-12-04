import type { BotSummary } from "@tetherbox/core/app";
import { PlusIcon } from "lucide-react";
import { Buddy } from "@tetherbox/ui/components/buddy";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@tetherbox/ui/components/select";
import { buttonVariants } from "@tetherbox/ui/components/button";
import { cn } from "@tetherbox/ui/lib/utils";

const NEW_BOT = "+new";

export function BotSelect({
  bots,
  value,
  onChange,
  onCreateBot,
}: {
  bots: readonly BotSummary[];
  value: string;
  onChange: (botId: string) => void;
  onCreateBot: () => void;
}) {
  const items = [
    ...bots.map((bot) => ({ value: bot.id, label: bot.name })),
    { value: NEW_BOT, label: "New bot" },
  ];
  const selected = bots.find((bot) => bot.id === value);

  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next === NEW_BOT) {
          onCreateBot();
        } else if (typeof next === "string") {
          onChange(next);
        }
      }}
    >
      <SelectTrigger
        aria-label="Bot"
        className={cn(
          buttonVariants({ variant: "ghost" }),
          "min-w-0 shrink px-2 dark:bg-transparent max-sm:px-1.5",
        )}
      >
        <SelectValue>
          {selected !== undefined && (
            <>
              <Buddy {...selected.buddy} size={28} />
              <span className="truncate max-sm:sr-only">{selected.name}</span>
            </>
          )}
        </SelectValue>
      </SelectTrigger>
      <SelectContent side="top" align="start" alignItemWithTrigger={false} className="min-w-48">
        <SelectGroup>
          {bots.map((bot) => (
            <SelectItem key={bot.id} value={bot.id}>
              <span className="flex items-center gap-2">
                <Buddy {...bot.buddy} size={28} />
                <span>{bot.name}</span>
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectSeparator className="my-0" />
        <SelectGroup>
          <SelectItem value={NEW_BOT} className="text-muted-foreground">
            <span className="flex items-center gap-2">
              <span className="grid size-7 place-items-center">
                <PlusIcon />
              </span>
              <span>New bot</span>
            </span>
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
