import type { ReactNode } from "react";
import { Card, CardDescription, CardHeader, CardTitle } from "@tetherbox/ui/components/card";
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

export function WindowCard({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10", className)}>
      <div className="flex items-center gap-1.5 border-b border-border px-4 py-3">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="size-2.5 rounded-full bg-foreground/15" />
        ))}
      </div>
      {children}
    </div>
  );
}

export function FeatureCard({
  title,
  description,
  figure,
  className,
}: {
  title: string;
  description: string;
  figure: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("gap-0 py-0", className)}>
      <div className="grid h-44 place-items-center border-b border-border px-6 text-foreground">
        <div className="w-full max-w-60">{figure}</div>
      </div>
      <CardHeader className="py-5">
        <CardTitle>{title}</CardTitle>
        <CardDescription className="leading-relaxed">{description}</CardDescription>
      </CardHeader>
    </Card>
  );
}
