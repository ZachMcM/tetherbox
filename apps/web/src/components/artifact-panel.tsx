import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { sessionArtifactUrl } from "@tetherbox/core/app";
import {
  AlertCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CodeIcon,
  DownloadIcon,
  EyeIcon,
  XIcon,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import { Spinner } from "@tetherbox/ui/components/spinner";
import type { FileArtifact, SessionArtifact } from "../lib/artifacts.ts";
import { GenerativeUiView } from "./generative-ui.tsx";
import { Markdown } from "./markdown.tsx";

async function fetchArtifactText(url: string): Promise<string> {
  const response = await fetch(url, { credentials: "same-origin" });

  if (!response.ok) {
    throw new Error(`Failed to load artifact (${response.status})`);
  }

  return response.text();
}

async function fetchArtifactBlob(url: string): Promise<Blob> {
  const response = await fetch(url, { credentials: "same-origin" });

  if (!response.ok) {
    throw new Error(`Failed to load artifact (${response.status})`);
  }

  return response.blob();
}

function ArtifactError({ message }: { message: string }) {
  return (
    <div className="p-4">
      <Alert variant="destructive">
        <AlertCircleIcon className="size-4" />
        <AlertTitle>Unable to load artifact</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    </div>
  );
}

function ArtifactLoading() {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Spinner className="size-5 text-muted-foreground" />
    </div>
  );
}

function MarkdownArtifactViewer({
  sessionId,
  artifact,
}: {
  sessionId: string;
  artifact: FileArtifact;
}) {
  const [showSource, setShowSource] = useState(false);
  const url = sessionArtifactUrl(sessionId, artifact.path);
  const query = useQuery({
    queryKey: ["artifact-text", sessionId, artifact.path],
    queryFn: () => fetchArtifactText(url),
  });

  if (query.isPending) {
    return <ArtifactLoading />;
  }

  if (query.error !== null) {
    return <ArtifactError message={query.error.message} />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-end border-b border-border px-3 py-1.5">
        <Button
          variant="ghost"
          size="xs"
          onClick={() => setShowSource((prev) => !prev)}
          className="h-6 gap-1 text-xs text-muted-foreground"
        >
          {showSource ? <EyeIcon className="size-3" /> : <CodeIcon className="size-3" />}
          {showSource ? "Preview" : "Source"}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-5">
        {showSource ? (
          <pre className="whitespace-pre-wrap font-mono text-xs text-foreground">{query.data}</pre>
        ) : (
          <Markdown content={query.data} />
        )}
      </div>
    </div>
  );
}

function ImageArtifactViewer({
  sessionId,
  artifact,
}: {
  sessionId: string;
  artifact: FileArtifact;
}) {
  const [failed, setFailed] = useState(false);
  const url = sessionArtifactUrl(sessionId, artifact.path);

  if (failed) {
    return <ArtifactError message={`Could not load image at ${artifact.path}.`} />;
  }

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/30 p-4">
      <img
        src={url}
        alt={artifact.title}
        onError={() => setFailed(true)}
        className="max-h-full max-w-full rounded-md object-contain shadow-sm"
      />
    </div>
  );
}

function HtmlArtifactViewer({
  sessionId,
  artifact,
}: {
  sessionId: string;
  artifact: FileArtifact;
}) {
  const url = sessionArtifactUrl(sessionId, artifact.path);
  const query = useQuery({
    queryKey: ["artifact-html", sessionId, artifact.path],
    queryFn: () => fetchArtifactText(url),
  });

  if (query.isPending) {
    return <ArtifactLoading />;
  }

  if (query.error !== null) {
    return <ArtifactError message={query.error.message} />;
  }

  return (
    <iframe
      title={artifact.title}
      sandbox="allow-scripts"
      srcDoc={query.data}
      className="h-full w-full flex-1 border-0 bg-white"
    />
  );
}

function PdfArtifactViewer({ sessionId, artifact }: { sessionId: string; artifact: FileArtifact }) {
  const url = sessionArtifactUrl(sessionId, artifact.path);
  const query = useQuery({
    queryKey: ["artifact-pdf", sessionId, artifact.path],
    queryFn: () => fetchArtifactBlob(url),
  });
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (query.data === undefined) {
      setObjectUrl(null);

      return;
    }

    const nextUrl = URL.createObjectURL(query.data);

    setObjectUrl(nextUrl);

    return () => {
      URL.revokeObjectURL(nextUrl);
    };
  }, [query.data]);

  if (query.isPending) {
    return <ArtifactLoading />;
  }

  if (query.error !== null) {
    return <ArtifactError message={query.error.message} />;
  }

  if (objectUrl === null) {
    return <ArtifactLoading />;
  }

  return (
    <iframe
      title={artifact.title}
      src={objectUrl}
      className="h-full w-full flex-1 border-0 bg-background"
    />
  );
}

function FileArtifactBody({ sessionId, artifact }: { sessionId: string; artifact: FileArtifact }) {
  switch (artifact.fileKind) {
    case "markdown":
      return <MarkdownArtifactViewer key={artifact.id} sessionId={sessionId} artifact={artifact} />;
    case "image":
      return <ImageArtifactViewer key={artifact.id} sessionId={sessionId} artifact={artifact} />;
    case "html":
      return <HtmlArtifactViewer key={artifact.id} sessionId={sessionId} artifact={artifact} />;
    case "pdf":
      return <PdfArtifactViewer key={artifact.id} sessionId={sessionId} artifact={artifact} />;
    default: {
      const exhaustive: never = artifact.fileKind;

      return exhaustive;
    }
  }
}

export function ArtifactPanel({
  sessionId,
  artifacts,
  activeArtifact,
  onSelect,
  onClose,
}: {
  sessionId: string;
  artifacts: readonly SessionArtifact[];
  activeArtifact: SessionArtifact;
  onSelect: (artifactId: string) => void;
  onClose: () => void;
}) {
  const activeIndex = artifacts.findIndex((entry) => entry.id === activeArtifact.id);
  const prevArtifact = activeIndex > 0 ? artifacts[activeIndex - 1] : undefined;
  const nextArtifact =
    activeIndex >= 0 && activeIndex < artifacts.length - 1 ? artifacts[activeIndex + 1] : undefined;
  const downloadUrl =
    activeArtifact.kind === "file" ? sessionArtifactUrl(sessionId, activeArtifact.path) : undefined;
  const kindLabel = activeArtifact.kind === "ui" ? "UI" : activeArtifact.fileKind.toUpperCase();

  return (
    <div className="flex h-full min-h-0 flex-col border-l border-border bg-background">
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="secondary" className="shrink-0">
            {kindLabel}
          </Badge>
          <span className="truncate text-sm font-medium">{activeArtifact.title}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {artifacts.length > 1 && (
            <div className="mr-1 flex items-center gap-0.5 text-xs text-muted-foreground">
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={prevArtifact === undefined}
                onClick={() => {
                  if (prevArtifact !== undefined) {
                    onSelect(prevArtifact.id);
                  }
                }}
                title="Previous artifact"
              >
                <ChevronLeftIcon className="size-3.5" />
              </Button>
              <span className="px-1 tabular-nums">
                {activeIndex + 1}/{artifacts.length}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={nextArtifact === undefined}
                onClick={() => {
                  if (nextArtifact !== undefined) {
                    onSelect(nextArtifact.id);
                  }
                }}
                title="Next artifact"
              >
                <ChevronRightIcon className="size-3.5" />
              </Button>
            </div>
          )}

          {downloadUrl !== undefined && (
            <a
              href={downloadUrl}
              download={activeArtifact.title}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="Download artifact"
            >
              <DownloadIcon className="size-3.5" />
            </a>
          )}

          <Button variant="ghost" size="icon-xs" onClick={onClose} title="Close artifact panel">
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {activeArtifact.kind === "file" ? (
        <FileArtifactBody sessionId={sessionId} artifact={activeArtifact} />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-5">
          <GenerativeUiView spec={activeArtifact.spec} />
        </div>
      )}
    </div>
  );
}
