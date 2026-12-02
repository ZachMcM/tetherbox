import type { ReactNode } from "react";
import {
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@tetherbox/ui/components/responsive-dialog";

export function WizardShell({
  icon,
  title,
  description,
  footer,
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string | undefined;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <ResponsiveDialogHeader className="pr-8">
        <ResponsiveDialogTitle className="flex min-w-0 items-center gap-2">
          {icon}
          <span className="truncate">{title}</span>
        </ResponsiveDialogTitle>
        {description !== undefined && (
          <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
        )}
      </ResponsiveDialogHeader>
      <div className="-m-1 min-h-0 flex-1 space-y-4 overflow-y-auto p-1">{children}</div>
      <ResponsiveDialogFooter>{footer}</ResponsiveDialogFooter>
    </>
  );
}
