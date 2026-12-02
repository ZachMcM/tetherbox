import { cn } from "@tetherbox/ui/lib/utils";
import { anthropicPath, type BrandIcon as BrandIconData } from "@/lib/brand-icons";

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

export function AnthropicIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn("size-4 shrink-0", className)}>
      <path d={anthropicPath} fill="#D97757" />
    </svg>
  );
}
