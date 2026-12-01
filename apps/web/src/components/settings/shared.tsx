import type { ReactNode } from "react";
import { ArrowLeftIcon, Trash2Icon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { cn } from "@tetherbox/ui/lib/utils";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@tetherbox/ui/components/select";

export function BackButton({ className, onClick }: { className?: string; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className={cn("-ml-2 w-fit text-muted-foreground", className)}
      onClick={onClick}
    >
      <ArrowLeftIcon className="size-3.5" />
      <span>Back</span>
    </Button>
  );
}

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
      {onBack !== undefined && <BackButton onClick={onBack} />}
      <div>
        <h2 className="font-heading text-xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm wrap-break-word text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

export function SettingGroup({
  title,
  description,
  action,
  empty,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  empty?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex min-h-7 items-center justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-medium">{title}</h3>
          {description !== undefined && (
            <p className="mt-0.5 text-xs wrap-break-word text-muted-foreground">{description}</p>
          )}
        </div>
        {empty === undefined && action}
      </div>
      {empty ?? (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {children}
        </div>
      )}
    </section>
  );
}

export function SettingRow({
  leading,
  title,
  description,
  status,
  control,
}: {
  leading?: ReactNode;
  title: ReactNode;
  description?: string | undefined;
  status?: ReactNode;
  control: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      {leading}
      <div className="min-w-0 flex-1">
        <div className="text-sm wrap-break-word font-medium">{title}</div>
        {description !== undefined && (
          <div className="mt-0.5 text-xs wrap-break-word text-muted-foreground">{description}</div>
        )}
        {status !== undefined && <div className="mt-1.5 sm:hidden">{status}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {status !== undefined && <div className="max-sm:hidden">{status}</div>}
        {control}
      </div>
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

interface SettingOption<T extends string> {
  value: T;
  label: string;
}

export function OptionSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly SettingOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        const match = options.find((option) => option.value === next);

        if (match !== undefined) {
          onChange(match.value);
        }
      }}
    >
      <SelectTrigger aria-label={label} className="w-32 sm:w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
