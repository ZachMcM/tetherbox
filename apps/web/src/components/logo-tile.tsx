import type { ReactNode } from "react";
import { cn } from "@tetherbox/ui/lib/utils";

const SIZES = {
  sm: "size-6 rounded-md [&>svg]:size-3.5",
  default: "size-8 rounded-lg [&>svg]:size-4",
} as const;

export function LogoTile({
  size = "default",
  children,
}: {
  size?: keyof typeof SIZES;
  children: ReactNode;
}) {
  return (
    <span
      data-slot="logo-tile"
      className={cn(
        "inline-flex shrink-0 items-center justify-center border border-border bg-background dark:border-input dark:bg-input/30",
        SIZES[size],
      )}
    >
      {children}
    </span>
  );
}
