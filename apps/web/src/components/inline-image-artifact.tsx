import { useState } from "react";
import { ImageOffIcon } from "lucide-react";
import { sessionArtifactUrl, type SessionArtifact } from "../lib/artifacts.ts";

export function InlineImageArtifact({
  sessionId,
  artifact,
}: {
  sessionId: string;
  artifact: SessionArtifact;
}) {
  const [failed, setFailed] = useState(false);
  const src = sessionArtifactUrl(sessionId, artifact.path);

  if (failed) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border px-3.5 py-2.5 text-sm text-muted-foreground">
        <ImageOffIcon className="size-4 shrink-0" />
        <span className="truncate">Could not load {artifact.path}</span>
      </div>
    );
  }

  return (
    <figure className="space-y-1.5">
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        className="block w-fit overflow-hidden rounded-xl border border-border bg-muted"
      >
        <img
          src={src}
          alt={artifact.title}
          onError={() => setFailed(true)}
          className="max-h-96 max-w-full object-contain"
        />
      </a>
      <figcaption className="truncate text-xs text-muted-foreground">{artifact.title}</figcaption>
    </figure>
  );
}
