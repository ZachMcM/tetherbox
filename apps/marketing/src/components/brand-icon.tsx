import { cn } from "@tetherbox/ui/lib/utils";
import type { BrandIcon as BrandIconData } from "@/lib/brand-icons";

export function BrandIcon({ icon, className }: { icon: BrandIconData; className?: string }) {
  return (
    <svg
      viewBox={icon.viewBox}
      aria-hidden="true"
      className={cn("size-5 shrink-0", className)}
      dangerouslySetInnerHTML={{ __html: icon.body }}
    />
  );
}
