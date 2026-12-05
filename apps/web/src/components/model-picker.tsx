import { Fragment, useMemo, useState, type KeyboardEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  LlmModelOption,
  LlmProvider,
  ModelEffort,
  ModelRef,
  ModelSelection,
} from "@tetherbox/core/app";
import { CheckIcon, ChevronDownIcon, CogIcon, SearchIcon, StarIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@tetherbox/ui/components/drawer";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@tetherbox/ui/components/input-group";
import { Kbd } from "@tetherbox/ui/components/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@tetherbox/ui/components/popover";
import { Separator } from "@tetherbox/ui/components/separator";
import { toast } from "@tetherbox/ui/components/toast";
import { Tabs, TabsList, TabsTrigger } from "@tetherbox/ui/components/tabs";
import { ToggleGroup, ToggleGroupItem } from "@tetherbox/ui/components/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@tetherbox/ui/components/tooltip";
import { useIsMobile } from "@tetherbox/ui/hooks/use-mobile";
import { cn } from "@tetherbox/ui/lib/utils";
import { appClient, expectOk, queryKeys } from "../lib/api.ts";
import { modelRefsEqual, nearestEffort, PI_DEFAULT_EFFORT } from "../lib/model-selection.ts";
import { ProviderIcon } from "./provider-icons.tsx";

const PREFERRED_MODEL_IDS: Readonly<Partial<Record<LlmProvider, readonly string[]>>> = {
  anthropic: ["claude-sonnet-4-6", "claude-sonnet-4-5", "claude-opus-4-6"],
  openai: ["gpt-5.2", "gpt-5.1", "gpt-5", "gpt-4.1"],
  "openai-codex": ["gpt-5.6-luna", "gpt-5.3-codex", "gpt-5.2-codex"],
  google: ["gemini-2.5-pro", "gemini-2.5-flash"],
  openrouter: ["~anthropic/claude-sonnet-latest", "anthropic/claude-sonnet-4.5"],
  opencode: ["claude-sonnet-4-5", "gpt-5.2"],
  xai: ["grok-4.7", "grok-4.6"],
  "github-copilot": ["claude-sonnet-4.6", "claude-sonnet-4.5", "claude-haiku-4.5"],
};

const FAVORITES_TAB = "favorites";

const SHORTCUT_MODIFIER = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl+";

function modelKey(model: ModelRef): string {
  return `${model.provider}:${model.auth}:${model.id}`;
}

function groupKey(model: Pick<ModelRef, "provider" | "auth">): string {
  return `${model.provider}:${model.auth}`;
}

function selectionFor(
  option: LlmModelOption,
  preferredEffort: ModelEffort | undefined,
): ModelSelection {
  const ref = { provider: option.provider, auth: option.auth, id: option.id };

  if (option.effortOptions.length <= 1) {
    return ref;
  }

  const effort = nearestEffort(
    option.effortOptions.map((entry) => entry.level),
    preferredEffort ?? PI_DEFAULT_EFFORT,
  );

  return effort !== undefined ? { ...ref, effort } : ref;
}

function pickSuggestedModel(models: readonly LlmModelOption[]): ModelSelection | null {
  const first = models[0];

  if (first === undefined) {
    return null;
  }

  for (const model of models) {
    const preferred = PREFERRED_MODEL_IDS[model.provider];

    if (preferred?.includes(model.id)) {
      return selectionFor(model, undefined);
    }
  }

  return selectionFor(first, undefined);
}

export function resolveAvailableModel(
  models: readonly LlmModelOption[],
  candidates: readonly (ModelSelection | null | undefined)[],
): ModelSelection | null {
  for (const candidate of candidates) {
    if (
      candidate !== null &&
      candidate !== undefined &&
      models.some((model) => modelRefsEqual(model, candidate))
    ) {
      return candidate;
    }
  }

  return pickSuggestedModel(models);
}

function matchesSearch(model: LlmModelOption, query: string): boolean {
  return `${model.name} ${model.id} ${model.provider} ${model.auth}`.toLowerCase().includes(query);
}

interface ModelGroup {
  readonly key: string;
  readonly provider: LlmProvider;
  readonly label: string;
  readonly items: LlmModelOption[];
}

function groupModels(models: readonly LlmModelOption[]): ModelGroup[] {
  const byKey = new Map<string, ModelGroup>();

  for (const model of models) {
    const key = groupKey(model);
    const existing = byKey.get(key);

    if (existing === undefined) {
      byKey.set(key, {
        key,
        provider: model.provider,
        label: `${model.provider} (${model.auth})`,
        items: [model],
      });
    } else {
      existing.items.push(model);
    }
  }

  return [...byKey.values()];
}

export function ModelPicker({
  models,
  value,
  onChange,
  onConfigureProviders,
  disabled = false,
  error = null,
  defaultEffort = PI_DEFAULT_EFFORT,
  variant = "outline",
  side = "bottom",
  align = "start",
  placeholder = "Select a model…",
}: {
  models: readonly LlmModelOption[];
  value: ModelSelection | null;
  onChange: (model: ModelSelection) => void;
  onConfigureProviders?: (() => void) | undefined;
  disabled?: boolean;
  error?: string | null;
  defaultEffort?: ModelEffort | null;
  variant?: "outline" | "ghost";
  side?: "top" | "bottom";
  align?: "start" | "end";
  placeholder?: string;
}) {
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [chosenTab, setChosenTab] = useState<string | null>(null);

  const groups = useMemo(() => groupModels(models), [models]);
  const favorites = models.filter((model) => model.favorite);

  const favoriteMutation = useMutation({
    mutationFn: async ({ model, favorite }: { model: ModelRef; favorite: boolean }) => {
      const json = { provider: model.provider, auth: model.auth, id: model.id };

      await expectOk(
        favorite
          ? await appClient.llm.favorites.$put({ json })
          : await appClient.llm.favorites.$delete({ json }),
      );
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.llmModels });
    },
    onError: (favoriteError) => {
      toast.add({
        type: "error",
        title: "Could not update favorites",
        description: favoriteError.message,
      });
    },
  });

  if (models.length === 0) {
    if (onConfigureProviders !== undefined) {
      return (
        <Button
          type="button"
          variant={variant}
          disabled={disabled}
          onClick={onConfigureProviders}
          className="gap-1.5 text-muted-foreground"
        >
          <CogIcon className="size-3.5" />
          <span>Configure provider</span>
        </Button>
      );
    }

    return (
      <span className="text-xs text-muted-foreground">
        Connect a provider first to choose a model.
      </span>
    );
  }

  const selectedOption =
    value === null ? undefined : models.find((entry) => modelRefsEqual(entry, value));
  const defaultTab =
    selectedOption !== undefined
      ? groupKey(selectedOption)
      : favorites.length > 0
        ? FAVORITES_TAB
        : (groups[0]?.key ?? FAVORITES_TAB);
  const activeTab = chosenTab ?? defaultTab;
  const query = search.trim().toLowerCase();
  const searching = query !== "";
  const listedModels = searching
    ? models.filter((model) => matchesSearch(model, query))
    : activeTab === FAVORITES_TAB
      ? favorites
      : (groups.find((group) => group.key === activeTab)?.items ?? []);
  const emptyMessage = searching
    ? "No matching models."
    : activeTab === FAVORITES_TAB
      ? "Star a model to pin it here."
      : "No models.";

  const effortOptions =
    selectedOption !== undefined && selectedOption.effortOptions.length > 1
      ? selectedOption.effortOptions
      : [];
  const preferredEffort = value?.effort ?? defaultEffort;
  const activeEffort =
    preferredEffort === null
      ? undefined
      : nearestEffort(
          effortOptions.map((entry) => entry.level),
          preferredEffort,
        );
  const inheritsEffort = effortOptions.length > 0 && preferredEffort === null;
  const activeEffortLabel = inheritsEffort
    ? "Inherited"
    : effortOptions.find((entry) => entry.level === activeEffort)?.label;
  const effortHeading = inheritsEffort ? "Reasoning (inherited)" : "Reasoning";

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);

    if (!nextOpen) {
      setSearch("");
      setChosenTab(null);
    }
  };

  const selectModel = (option: LlmModelOption) => {
    if (disabled) {
      return;
    }

    onChange(selectionFor(option, value?.effort));
    handleOpenChange(false);
  };

  const handleShortcut = (event: KeyboardEvent<HTMLDivElement>) => {
    if (searching || !(event.metaKey || event.ctrlKey) || !/^[1-9]$/.test(event.key)) {
      return;
    }

    const option = listedModels[Number(event.key) - 1];

    if (option !== undefined) {
      event.preventDefault();
      selectModel(option);
    }
  };

  const trigger = (
    <Button
      type="button"
      variant={variant}
      disabled={disabled}
      className={cn(
        "justify-between",
        variant === "outline" && "font-normal",
        variant === "ghost" && "px-2",
        variant === "ghost" ? "max-w-full sm:max-w-72" : "w-full",
      )}
    />
  );

  const triggerLabel = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        {value !== null && <ProviderIcon provider={value.provider} className="size-3.5" />}
        <span className="truncate">{selectedOption?.name ?? value?.id ?? placeholder}</span>
        {activeEffortLabel !== undefined && (
          <span
            className={cn("shrink-0 text-muted-foreground", variant === "ghost" && "max-sm:hidden")}
          >
            {activeEffortLabel}
          </span>
        )}
      </span>
      <ChevronDownIcon
        className={cn(
          "shrink-0",
          variant === "ghost" ? "size-4 text-muted-foreground" : "size-3.5 opacity-50",
        )}
      />
    </>
  );

  const selectTab = (next: string) => {
    setChosenTab(next);
    setSearch("");
  };

  const selectEffort = (effort: ModelEffort) => {
    if (!disabled && value !== null) {
      onChange({ ...value, effort });
    }
  };

  const selectionError =
    error === null ? null : (
      <p role="alert" className="px-3 pb-2 text-xs text-destructive">
        {error}
      </p>
    );

  const modelList = (
    <ModelList
      models={listedModels}
      value={value}
      emptyMessage={emptyMessage}
      showShortcuts={!isMobile && !searching}
      onSelect={selectModel}
      onToggleFavorite={(model) => favoriteMutation.mutate({ model, favorite: !model.favorite })}
    />
  );

  if (isMobile) {
    return (
      <div className="min-w-0">
        <Drawer open={open} onOpenChange={handleOpenChange} showSwipeHandle>
          <DrawerTrigger render={trigger}>{triggerLabel}</DrawerTrigger>
          <DrawerContent className="h-[min(36rem,calc(100dvh-6rem))]">
            <DrawerTitle className="sr-only">Choose a model</DrawerTitle>
            <div className="flex flex-col gap-2 px-3 pt-2">
              <ModelSearch value={search} onChange={setSearch} />
              <ProviderTabs
                orientation="horizontal"
                groups={groups}
                value={searching ? null : activeTab}
                onValueChange={selectTab}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pt-2 pb-1.5">
              {modelList}
            </div>
            {selectionError}
            {effortOptions.length > 0 && (
              <div className="flex flex-col gap-1.5 border-t border-border px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <span className="text-xs text-muted-foreground">{effortHeading}</span>
                <ToggleGroup
                  variant="outline"
                  disabled={disabled}
                  spacing={1}
                  className="grid w-full grid-cols-3"
                  value={activeEffort === undefined ? [] : [activeEffort]}
                  onValueChange={(next) => {
                    const effort = effortOptions.find((entry) => entry.level === next[0]);

                    if (effort !== undefined) {
                      selectEffort(effort.level);
                    }
                  }}
                >
                  {effortOptions.map((entry) => (
                    <ToggleGroupItem key={entry.level} value={entry.level}>
                      {entry.label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            )}
          </DrawerContent>
        </Drawer>
      </div>
    );
  }

  return (
    // Base UI renders focus-guard spans beside the open trigger; this box keeps them from
    // changing the parent's `space-y-*` margins.
    <div className="min-w-0">
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger render={trigger}>{triggerLabel}</PopoverTrigger>
        <PopoverContent
          side={side}
          align={align}
          className={cn(
            "h-80 flex-row gap-0 p-0",
            effortOptions.length > 0
              ? "w-[min(36rem,calc(100vw-2rem))]"
              : "w-[min(28rem,calc(100vw-2rem))]",
          )}
          onKeyDown={handleShortcut}
        >
          <ProviderTabs
            orientation="vertical"
            groups={groups}
            value={searching ? null : activeTab}
            onValueChange={selectTab}
            className="border-r border-border p-1.5"
          />

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="p-2">
              <ModelSearch value={search} onChange={setSearch} autoFocus />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">{modelList}</div>
            {selectionError}
          </div>
          {effortOptions.length > 0 && (
            <div className="flex w-32 shrink-0 flex-col gap-0.5 border-l border-border p-1.5">
              <span className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">
                {effortHeading}
              </span>
              {effortOptions.map((entry) => {
                const checked = entry.level === activeEffort;

                return (
                  <Button
                    key={entry.level}
                    type="button"
                    variant="ghost"
                    aria-pressed={checked}
                    disabled={disabled}
                    onClick={() => selectEffort(entry.level)}
                    className="justify-between font-normal"
                  >
                    <span>{entry.label}</span>
                    {checked && <CheckIcon className="text-muted-foreground" />}
                  </Button>
                );
              })}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ModelSearch({
  value,
  onChange,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <InputGroup>
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search models…"
        autoFocus={autoFocus}
      />
    </InputGroup>
  );
}

function ProviderTabs({
  orientation,
  groups,
  value,
  onValueChange,
  className,
}: {
  orientation: "horizontal" | "vertical";
  groups: readonly ModelGroup[];
  value: string | null;
  onValueChange: (value: string) => void;
  className?: string;
}) {
  const vertical = orientation === "vertical";
  const tabs = [
    { key: FAVORITES_TAB, label: "Favorites", icon: <StarIcon className="size-5" /> },
    ...groups.map((group) => ({
      key: group.key,
      label: group.label,
      icon: <ProviderIcon provider={group.provider} className="size-5" />,
    })),
  ];

  return (
    <Tabs
      orientation={orientation}
      value={value}
      onValueChange={(next) => onValueChange(String(next))}
      className={cn("shrink-0 gap-0", !vertical && "-mx-3 overflow-x-auto px-3 pb-1.5", className)}
    >
      <TabsList
        variant="line"
        className={cn("gap-2", !vertical && "justify-start group-data-horizontal/tabs:h-11")}
      >
        {tabs.map((tab, index) => {
          const triggerProps = {
            value: tab.key,
            "aria-label": tab.label,
            className: cn("size-10", !vertical && "flex-none"),
          };

          return (
            <Fragment key={tab.key}>
              {vertical ? (
                <Tooltip>
                  <TooltipTrigger render={<TabsTrigger {...triggerProps} />}>
                    {tab.icon}
                  </TooltipTrigger>
                  <TooltipContent side="right">{tab.label}</TooltipContent>
                </Tooltip>
              ) : (
                <TabsTrigger {...triggerProps}>{tab.icon}</TabsTrigger>
              )}
              {index === 0 && (
                <Separator
                  orientation={vertical ? "horizontal" : "vertical"}
                  className={vertical ? "w-6" : "h-6 data-vertical:self-center"}
                />
              )}
            </Fragment>
          );
        })}
      </TabsList>
    </Tabs>
  );
}

function ModelList({
  models,
  value,
  emptyMessage,
  showShortcuts,
  onSelect,
  onToggleFavorite,
}: {
  models: readonly LlmModelOption[];
  value: ModelSelection | null;
  emptyMessage: string;
  showShortcuts: boolean;
  onSelect: (model: LlmModelOption) => void;
  onToggleFavorite: (model: LlmModelOption) => void;
}) {
  if (models.length === 0) {
    return <p className="py-6 text-center text-xs text-muted-foreground">{emptyMessage}</p>;
  }

  return models.map((option, index) => {
    const checked = value !== null && modelRefsEqual(option, value);

    return (
      <div key={modelKey(option)} className="group/model flex items-center gap-1">
        <Button
          type="button"
          variant="ghost"
          title={option.id}
          aria-pressed={checked}
          onClick={() => onSelect(option)}
          className="min-w-0 flex-1 justify-start gap-2 font-normal max-md:h-10"
        >
          <ProviderIcon provider={option.provider} className="size-4" />
          <span className="truncate">{option.name}</span>
          {checked && <CheckIcon className="text-muted-foreground" />}
          {showShortcuts && index < 9 && (
            <Kbd className="ml-auto">
              {SHORTCUT_MODIFIER}
              {index + 1}
            </Kbd>
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={option.favorite ? "Remove from favorites" : "Add to favorites"}
          aria-pressed={option.favorite}
          onClick={() => onToggleFavorite(option)}
          className={cn(
            "text-muted-foreground max-md:size-10",
            !option.favorite &&
              "md:opacity-0 md:group-hover/model:opacity-100 md:focus-visible:opacity-100",
          )}
        >
          <StarIcon className={cn(option.favorite && "fill-current text-foreground")} />
        </Button>
      </div>
    );
  });
}
