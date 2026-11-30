import type { ReactNode } from "react";
import { ArrowLeftIcon, ChevronDownIcon, ChevronRightIcon, Trash2Icon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";

export function SectionHeader({
  title,
  description,
  onBack,
}: {
  title: ReactNode;
  description: string;
  onBack?: (() => void) | undefined;
}) {
  return (
    <div className="space-y-4">
      {onBack !== undefined && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="-ml-2 text-muted-foreground"
          onClick={onBack}
        >
          <ArrowLeftIcon className="size-3.5" />
          <span>Back</span>
        </Button>
      )}
      <div>
        <h2 className="font-heading text-xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

export function SettingGroup({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-sm font-medium">{title}</h3>
        {action}
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {children}
      </div>
    </section>
  );
}

export function SettingRow({
  leading,
  title,
  description,
  control,
}: {
  leading?: ReactNode;
  title: ReactNode;
  description?: string | undefined;
  control: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      {leading}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        {description !== undefined && (
          <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export function ExpandableRow({
  icon,
  title,
  badges,
  detail,
  expanded,
  onToggle,
  actions,
  children,
}: {
  icon: ReactNode;
  title: string;
  badges?: ReactNode;
  detail?: string | undefined;
  expanded: boolean;
  onToggle?: (() => void) | undefined;
  actions: ReactNode;
  children: ReactNode;
}) {
  const Chevron = expanded ? ChevronDownIcon : ChevronRightIcon;

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <button
          type="button"
          disabled={onToggle === undefined}
          aria-expanded={onToggle === undefined ? undefined : expanded}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left enabled:cursor-pointer"
        >
          {onToggle === undefined ? (
            <span className="size-3.5 shrink-0" />
          ) : (
            <Chevron className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          {icon}
          <span className="shrink-0 text-sm font-medium">{title}</span>
          {badges}
          {detail !== undefined && (
            <span className="min-w-0 truncate text-xs text-muted-foreground">{detail}</span>
          )}
        </button>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </div>
      {expanded && onToggle !== undefined && (
        <div className="space-y-4 border-t border-border/60 bg-muted/20 px-4 py-3.5">
          {children}
        </div>
      )}
    </div>
  );
}

export function RemoveRowButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled?: boolean | undefined;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="destructive"
      size="icon-xs"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Trash2Icon />
    </Button>
  );
}
