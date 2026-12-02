"use client";

import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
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
    <Button
      variant="outline"
      size="lg"
      onClick={copy}
      aria-label="Copy install command"
      className={cn("max-w-full justify-start gap-3 font-mono text-xs font-normal", className)}
    >
      <span className="text-muted-foreground select-none">$</span>
      <span className="truncate">{installCommand}</span>
      {copied ? (
        <CheckIcon data-icon="inline-end" className="ml-auto text-muted-foreground" />
      ) : (
        <CopyIcon data-icon="inline-end" className="ml-auto text-muted-foreground" />
      )}
    </Button>
  );
}
