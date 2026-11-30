import { createContext, use, useEffect, useRef, type ComponentType, type ReactNode } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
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

export interface WizardShellProps {
  icon: ReactNode;
  title: string;
  description?: string | undefined;
  steps?: readonly WizardStepPill[];
  onBack: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

const WizardLayoutContext = createContext<ComponentType<WizardShellProps>>(InlineWizardLayout);

export const WizardLayoutProvider = WizardLayoutContext.Provider;

export function WizardShell(props: WizardShellProps) {
  const Layout = use(WizardLayoutContext);

  return <Layout {...props} />;
}

function InlineWizardLayout({
  icon,
  title,
  description,
  steps = [],
  onBack,
  footer,
  children,
}: WizardShellProps) {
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

      <WizardStepPills steps={steps} />

      <div className="space-y-4">{children}</div>

      {footer !== undefined && (
        <div className="flex justify-end gap-2 border-t border-border pt-4">{footer}</div>
      )}
    </div>
  );
}

export function WizardStepPills({ steps }: { steps: readonly WizardStepPill[] }) {
  if (steps.length < 2) {
    return null;
  }

  return (
    <ol className="flex flex-wrap gap-1.5">
      {steps.map((step) => (
        <li key={step.key}>
          <button
            type="button"
            disabled={step.active || step.onSelect === undefined}
            onClick={step.onSelect}
            aria-current={step.active ? "step" : undefined}
            className={cn(
              "rounded-4xl outline-none transition-opacity enabled:cursor-pointer focus-visible:ring-[3px] focus-visible:ring-ring/50",
              !step.active && "opacity-60 enabled:hover:opacity-100",
            )}
          >
            <StatusBadge status={step.done ? "success" : "attention"}>{step.label}</StatusBadge>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function setupToastId(key: string): string {
  return `integration-setup:${key}`;
}

export function useSetupCompletion(complete: boolean | undefined, onComplete: () => void) {
  const previous = useRef(complete);

  useEffect(() => {
    if (complete === true && previous.current === false) {
      onComplete();
    }

    previous.current = complete;
  }, [complete, onComplete]);
}

export function CenteredSpinner() {
  return (
    <div className="flex justify-center py-6">
      <Spinner className="size-4 text-muted-foreground" />
    </div>
  );
}
