import { cn } from "@tetherbox/ui/lib/utils";

export function TetherboxWordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-heading font-semibold tracking-tight",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-[1.6em] shrink-0 bg-current [mask:url(/logo.svg)_center/contain_no-repeat]"
      />
      Tetherbox
    </span>
  );
}
