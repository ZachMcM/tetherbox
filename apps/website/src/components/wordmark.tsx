import { cn } from "@tetherbox/ui/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-[1.6em] shrink-0 bg-current [mask:url(/logo.svg)_center/contain_no-repeat]",
        className,
      )}
    />
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 font-semibold tracking-tight", className)}
    >
      <LogoMark />
      Tetherbox
    </span>
  );
}
