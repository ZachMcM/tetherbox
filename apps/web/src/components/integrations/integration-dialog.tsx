import type { ReactNode } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
} from "@tetherbox/ui/components/responsive-dialog";

export function IntegrationDialog({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <ResponsiveDialogContent dialogClassName="flex max-h-[85vh] flex-col sm:max-w-xl">
        {children}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
