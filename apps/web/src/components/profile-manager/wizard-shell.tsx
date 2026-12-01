import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@tetherbox/ui/components/card";
import {
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";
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

export type WizardPresentation = "card" | "dialog";

const WizardPresentationContext = createContext<WizardPresentation>("card");

export const WizardPresentationProvider = WizardPresentationContext.Provider;

interface WizardShellProps {
  icon: ReactNode;
  title: string;
  status?: ReactNode;
  description?: string | undefined;
  steps?: readonly WizardStepPill[];
  onBack: () => void;
  headerAction?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function WizardShell({
  icon,
  title,
  status,
  description,
  steps = [],
  onBack,
  headerAction,
  footer,
  children,
}: WizardShellProps) {
  const presentation = useContext(WizardPresentationContext);

  if (presentation === "dialog") {
    return (
      <>
        <ResponsiveDialogHeader className="pr-8">
          <div className="flex min-w-0 items-center gap-2">
            <ResponsiveDialogTitle className="flex min-w-0 items-center gap-2">
              {icon}
              <span className="truncate">{title}</span>
            </ResponsiveDialogTitle>
            {status}
          </div>
          {description !== undefined && (
            <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
          )}
        </ResponsiveDialogHeader>
        {headerAction}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <WizardStepPills steps={steps} />
          {children}
        </div>
        {footer !== undefined && <ResponsiveDialogFooter>{footer}</ResponsiveDialogFooter>}
      </>
    );
  }

  return (
    <Card className="mx-auto min-h-0 w-full max-w-2xl">
      <CardHeader>
        <div className="flex min-w-0 items-center gap-2">
          <CardTitle className="flex min-w-0 items-center gap-2">
            {icon}
            <span className="truncate">{title}</span>
          </CardTitle>
          {status}
        </div>
        {description !== undefined && <CardDescription>{description}</CardDescription>}
        {headerAction !== undefined && <CardAction>{headerAction}</CardAction>}
      </CardHeader>
      <CardContent className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <WizardStepPills steps={steps} />
        {children}
      </CardContent>
      <CardFooter className="flex-wrap gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeftIcon className="size-3.5" />
          <span>Back</span>
        </Button>
        {footer !== undefined && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{footer}</div>
        )}
      </CardFooter>
    </Card>
  );
}

function WizardStepPills({ steps }: { steps: readonly WizardStepPill[] }) {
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
