import { CheckIcon } from "lucide-react";
import { cn } from "@tetherbox/ui/lib/utils";
import { usePreferences, type TranscriptTextSize } from "../../lib/preferences.ts";
import { useTheme, type Theme } from "../theme-provider.tsx";
import { OptionSelect, SectionHeader, SettingGroup, SettingRow } from "./shared.tsx";

const THEME_OPTIONS = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const satisfies readonly { value: Theme; label: string }[];

const TEXT_SIZE_OPTIONS = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
] as const satisfies readonly { value: TranscriptTextSize; label: string }[];

type PreviewScheme = "light" | "dark";

const PREVIEW_PALETTES = {
  light: {
    surface: "bg-white",
    sidebar: "border-neutral-200 bg-neutral-50",
    outline: "border-neutral-300",
    bar: "bg-neutral-200",
    popover: "border-neutral-200 bg-white shadow-sm",
    composer: "border-neutral-200 bg-white",
    send: "bg-neutral-900",
  },
  dark: {
    surface: "bg-neutral-950",
    sidebar: "border-neutral-800 bg-neutral-900",
    outline: "border-neutral-700",
    bar: "bg-neutral-800",
    popover: "border-neutral-800 bg-neutral-900",
    composer: "border-neutral-800 bg-neutral-900",
    send: "bg-neutral-100",
  },
} as const satisfies Record<PreviewScheme, Record<string, string>>;

const STATUS_DOTS = ["bg-emerald-500", "bg-sky-500", "bg-amber-500"] as const;

function AppPreview({ scheme, className }: { scheme: PreviewScheme; className?: string }) {
  const palette = PREVIEW_PALETTES[scheme];

  return (
    <div aria-hidden="true" className={cn("absolute inset-0 flex", palette.surface, className)}>
      <div className={cn("flex w-[24%] flex-col gap-[6%] border-r p-[5%]", palette.sidebar)}>
        <div className={cn("h-[8%] rounded-full border", palette.outline)} />
        <div className={cn("h-[6%] w-[85%] rounded-full", palette.bar)} />
        <div className={cn("h-[6%] w-[70%] rounded-full", palette.bar)} />
        <div className={cn("h-[6%] w-[80%] rounded-full", palette.bar)} />
      </div>
      <div className="relative flex-1">
        <div
          className={cn("absolute top-[12%] right-[36%] h-[9%] w-[28%] rounded-full", palette.bar)}
        />
        <div
          className={cn("absolute top-[32%] left-[8%] h-[6%] w-[44%] rounded-full", palette.bar)}
        />
        <div
          className={cn("absolute top-[44%] left-[8%] h-[6%] w-[32%] rounded-full", palette.bar)}
        />
        <div
          className={cn(
            "absolute top-[10%] right-[6%] flex h-[46%] w-[25%] flex-col justify-evenly rounded-md border px-[5%]",
            palette.popover,
          )}
        >
          {STATUS_DOTS.map((dot) => (
            <div key={dot} className="flex items-center gap-[14%]">
              <span className={cn("size-1 shrink-0 rounded-full", dot)} />
              <span className={cn("h-1 flex-1 rounded-full", palette.bar)} />
            </div>
          ))}
        </div>
        <div
          className={cn(
            "absolute inset-x-[8%] bottom-[10%] flex h-[16%] items-center justify-between rounded-lg border px-[3%]",
            palette.composer,
          )}
        >
          <span className={cn("h-[30%] w-[40%] rounded-full", palette.bar)} />
          <span className={cn("aspect-square h-[60%] rounded-full", palette.send)} />
        </div>
      </div>
    </div>
  );
}

function ThemeCard({
  theme,
  label,
  selected,
  onSelect,
}: {
  theme: Theme;
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex cursor-pointer flex-col gap-2.5 rounded-xl border bg-card p-2 pb-3 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        selected
          ? "border-primary ring-1 ring-primary"
          : "border-border text-muted-foreground hover:border-foreground/20 hover:text-foreground",
      )}
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg ring-1 ring-foreground/10">
        {theme === "system" ? (
          <>
            <AppPreview scheme="light" />
            <AppPreview scheme="dark" className="[clip-path:inset(0_0_0_50%)]" />
          </>
        ) : (
          <AppPreview scheme={theme} />
        )}
      </div>
      <span className={cn("flex items-center justify-center gap-1.5", selected && "font-medium")}>
        {selected && <CheckIcon className="size-3.5" />}
        {label}
      </span>
    </button>
  );
}

export function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  const { preferences, updatePreferences } = usePreferences();

  return (
    <div className="space-y-6">
      <SectionHeader title="Appearance" description="Choose how Tetherbox looks on this browser." />

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Color scheme</h3>
        <div
          role="radiogroup"
          aria-label="Color scheme"
          className="grid grid-cols-3 gap-2 sm:gap-3"
        >
          {THEME_OPTIONS.map((option) => (
            <ThemeCard
              key={option.value}
              theme={option.value}
              label={option.label}
              selected={theme === option.value}
              onSelect={() => setTheme(option.value)}
            />
          ))}
        </div>
      </section>

      <SettingGroup title="Text">
        <SettingRow
          title="Message text size"
          description="Sets the size of messages in conversations."
          control={
            <OptionSelect
              label="Message text size"
              value={preferences.textSize}
              options={TEXT_SIZE_OPTIONS}
              onChange={(textSize) => updatePreferences({ textSize })}
            />
          }
        />
      </SettingGroup>
    </div>
  );
}
