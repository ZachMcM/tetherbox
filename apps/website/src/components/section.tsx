import type { ReactNode } from "react";
import { cn } from "@tetherbox/ui/lib/utils";

export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("mx-auto w-full max-w-[1180px] px-5 sm:px-8", className)}>{children}</div>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        "font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase",
        className,
      )}
    >
      {children}
    </p>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  children,
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-6 md:grid-cols-2 md:gap-12", className)}>
      <div>
        <Eyebrow className="mb-5">{eyebrow}</Eyebrow>
        <h2 className="text-[2rem] leading-[1.08] font-medium tracking-[-0.03em] text-balance sm:text-[2.6rem]">
          {title}
        </h2>
      </div>
      {children !== undefined && (
        <div className="text-[17px] leading-relaxed text-muted-foreground md:pt-10">{children}</div>
      )}
    </div>
  );
}

export function Window({
  title,
  className,
  bodyClassName,
  children,
}: {
  title?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card/70 shadow-[0_24px_80px_-24px_rgb(0_0_0/0.8)] backdrop-blur",
        className,
      )}
    >
      <div className="flex h-9 items-center gap-2 border-b border-border px-3.5">
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        {title !== undefined && (
          <span className="ml-2 truncate font-mono text-[11px] text-muted-foreground">{title}</span>
        )}
      </div>
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}
