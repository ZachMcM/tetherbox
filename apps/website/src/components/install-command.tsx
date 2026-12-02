"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { cn } from "@tetherbox/ui/lib/utils";
import { trackInstallCopied, type CtaLocation } from "@/lib/analytics";
import { installCommand } from "@/lib/site";

export function InstallCommand({
  location,
  className,
}: {
  location: CtaLocation;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;

    const timer = setTimeout(() => setCopied(false), 1600);

    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    await navigator.clipboard.writeText(installCommand);
    setCopied(true);
    trackInstallCopied(location);
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label="Copy install command"
      className={cn(
        "group inline-flex h-11 max-w-full items-center gap-3 rounded-lg border border-border bg-card/60 pr-3 pl-4 font-mono text-[13px] text-foreground/90 transition-colors hover:border-foreground/20 hover:bg-card",
        className,
      )}
    >
      <span className="text-muted-foreground select-none">$</span>
      <span className="truncate">{installCommand}</span>
      <span className="ml-auto grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors group-hover:text-foreground">
        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      </span>
    </button>
  );
}
