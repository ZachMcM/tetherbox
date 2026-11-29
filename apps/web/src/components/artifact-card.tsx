import { AppWindowIcon, CodeIcon, FileIcon, FileTextIcon, type LucideIcon } from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import type { PanelArtifact } from "../lib/artifacts.ts";

const KIND_ICONS: Record<PanelArtifact["kind"], LucideIcon> = {
  markdown: FileTextIcon,
  html: CodeIcon,
  react: AppWindowIcon,
  pdf: FileIcon,
};

export function ArtifactCard({
  artifact,
  active,
  onToggle,
}: {
  artifact: PanelArtifact;
  active: boolean;
  onToggle: () => void;
}) {
  const Icon = KIND_ICONS[artifact.kind];

  return (
    <div
      className={`flex w-full items-center justify-between gap-3 rounded-xl border border-border px-3.5 py-2.5 transition-colors ${
        active ? "bg-muted/60" : "bg-card"
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-card-foreground">{artifact.title}</div>
          <div className="truncate font-mono text-xs text-muted-foreground">{artifact.path}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Badge variant="secondary">{artifact.kind.toUpperCase()}</Badge>
        <Button variant="outline" size="sm" onClick={onToggle}>
          {active ? "Close" : "Open"}
        </Button>
      </div>
    </div>
  );
}
