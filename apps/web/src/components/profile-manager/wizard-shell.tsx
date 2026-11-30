import type { ReactNode } from "react";
import { ArrowLeftIcon, CheckIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { cn } from "@tetherbox/ui/lib/utils";

interface WizardStepPill {
  readonly key: string;
  readonly label: string;
  readonly done: boolean;
  readonly active: boolean;
  readonly onSelect: (() => void) | undefined;
}

export function stepPillSelect<K>({
  key,
  isCurrent,
  isPinned,
  done,
  setSelected,
}: {
  key: K;
  isCurrent: boolean;
  isPinned: boolean;
  done: boolean;
  setSelected: (key: K | null) => void;
}): (() => void) | undefined {
  if (isCurrent || isPinned) {
    return () => setSelected(null);
  }

  return done ? () => setSelected(key) : undefined;
}

export function WizardShell({
  icon,
  title,
  description,
  steps = [],
  onBack,
  footer,
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string | undefined;
  steps?: readonly WizardStepPill[];
  onBack: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-5">
      <div className="space-y-3">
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
        <div className="flex items-center gap-2.5">
          {icon}
          <h2 className="font-heading text-lg font-semibold tracking-tight">{title}</h2>
        </div>
        {description !== undefined && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>

      {steps.length > 0 && (
        <ol className="flex flex-wrap gap-1.5">
          {steps.map((step, index) => (
            <li key={step.key}>
              <button
                type="button"
                disabled={step.onSelect === undefined}
                onClick={step.onSelect}
                aria-current={step.active ? "step" : undefined}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors enabled:cursor-pointer enabled:hover:bg-muted/60",
                  step.active
                    ? "border-primary/40 bg-primary/5 font-medium text-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {step.done ? (
                  <CheckIcon className="size-3 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <span className="tabular-nums">{index + 1}</span>
                )}
                <span>{step.label}</span>
              </button>
            </li>
          ))}
        </ol>
      )}

      <div className="space-y-4">{children}</div>

      {footer !== undefined && (
        <div className="flex justify-end gap-2 border-t border-border pt-4">{footer}</div>
      )}
    </div>
  );
}

export function CenteredSpinner() {
  return (
    <div className="flex justify-center py-6">
      <Spinner className="size-4 text-muted-foreground" />
    </div>
  );
}
