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

export type WizardPresentation = "card" | "dialog";

const WizardPresentationContext = createContext<WizardPresentation>("card");

export const WizardPresentationProvider = WizardPresentationContext.Provider;

interface WizardShellProps {
  icon: ReactNode;
  title: string;
  status?: ReactNode;
  description?: string | undefined;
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
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">{children}</div>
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
      <CardContent className="min-h-0 flex-1 space-y-4 overflow-y-auto">{children}</CardContent>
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
