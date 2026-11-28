import {
  CodeIcon,
  FileIcon,
  FileTextIcon,
  ImageIcon,
  LayoutGridIcon,
  PanelRightOpenIcon,
} from "lucide-react";
import { Badge } from "@tetherbox/ui/components/badge";
import type { SessionArtifact } from "../lib/artifacts.ts";

function ArtifactIcon({ artifact }: { artifact: SessionArtifact }) {
  if (artifact.kind === "ui") {
    return <LayoutGridIcon className="size-4 shrink-0 text-muted-foreground" />;
  }

  switch (artifact.fileKind) {
    case "markdown":
      return <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />;
    case "image":
      return <ImageIcon className="size-4 shrink-0 text-muted-foreground" />;
    case "html":
      return <CodeIcon className="size-4 shrink-0 text-muted-foreground" />;
    case "pdf":
      return <FileIcon className="size-4 shrink-0 text-muted-foreground" />;
    default: {
      const exhaustive: never = artifact.fileKind;

      return exhaustive;
    }
  }
}

function artifactBadgeLabel(artifact: SessionArtifact): string {
  return artifact.kind === "ui" ? "UI" : artifact.fileKind.toUpperCase();
}

export function ArtifactCard({
  artifact,
  active,
  onOpen,
}: {
  artifact: SessionArtifact;
  active: boolean;
  onOpen: () => void;
}) {
  const subtitle = artifact.kind === "file" ? artifact.path : "Interactive UI";

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50 ${
        active ? "border-primary/50 ring-1 ring-primary/20" : "border-border"
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <ArtifactIcon artifact={artifact} />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-card-foreground">{artifact.title}</div>
          <div className="truncate font-mono text-xs text-muted-foreground">{subtitle}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Badge variant="secondary">{artifactBadgeLabel(artifact)}</Badge>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <PanelRightOpenIcon className="size-3.5" />
          {active ? "Viewing" : "Open"}
        </span>
      </div>
    </button>
  );
}
