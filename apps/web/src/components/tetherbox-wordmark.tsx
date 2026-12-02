import { cn } from "@tetherbox/ui/lib/utils";

export function TetherboxWordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 font-heading font-semibold tracking-tight",
        className,
      )}
    >
      <img src="/logo.svg" alt="" className="size-[1.5em] shrink-0" />
      Tetherbox
    </span>
  );
}
