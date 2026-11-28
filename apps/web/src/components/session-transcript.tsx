import {
  AlertCircleIcon,
  BrainIcon,
  CheckCircle2Icon,
  FileTextIcon,
  MessageSquareIcon,
  WrenchIcon,
} from "lucide-react";
import { REQUEST_AUTH_TOOL_NAME, type SessionRecord } from "@tetherbox/core/app";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@tetherbox/ui/components/attachment";
import { Bubble, BubbleContent } from "@tetherbox/ui/components/bubble";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { Message, MessageContent } from "@tetherbox/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@tetherbox/ui/components/message-scroller";
import { Spinner } from "@tetherbox/ui/components/spinner";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@tetherbox/ui/components/trace";
import { usePreferences, type TranscriptVerbosity } from "../lib/preferences.ts";
import {
  formatToolPayload,
  type AssistantBlock,
  type DisplayItem,
  type DisplayToolBlock,
  type DisplayUserAttachment,
} from "../lib/transcript.ts";
import {
  AuthRequestCard,
  parseRequestAuthArgs,
  type AuthCompletionHandler,
} from "./auth-request-card.tsx";
import { Markdown } from "./markdown.tsx";

function ToolStatusIcon({ status }: { status: DisplayToolBlock["status"] }) {
  switch (status) {
    case "running":
      return <Spinner className="size-3.5" />;
    case "error":
      return <AlertCircleIcon className="size-3.5" />;
    case "done":
      return <WrenchIcon className="size-3.5" />;
    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
}

function ToolTraceItem({ tool, defaultOpen }: { tool: DisplayToolBlock; defaultOpen: boolean }) {
  const status = tool.status === "done" ? undefined : tool.status;
  const duration =
    tool.durationMs !== undefined ? `${(tool.durationMs / 1000).toFixed(1)}s` : undefined;

  return (
    <TraceCollapsible key={defaultOpen ? "open" : "closed"} defaultOpen={defaultOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine {...(status !== undefined ? { status } : {})}>
          <TraceIcon>
            <ToolStatusIcon status={tool.status} />
          </TraceIcon>
          <TraceTitle>{tool.toolName}</TraceTitle>
          {duration !== undefined && <TraceDescription>{duration}</TraceDescription>}
          {tool.status === "done" && (
            <TraceIcon>
              <CheckCircle2Icon className="size-3.5 text-muted-foreground/70" />
            </TraceIcon>
          )}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div className="space-y-2 text-xs">
          <div>
            <div className="mb-1 font-medium text-foreground/80">Input</div>
            <pre className="max-h-48 overflow-auto rounded-lg bg-muted p-2.5 font-mono text-xs text-foreground">
              {formatToolPayload(tool.args)}
            </pre>
          </div>
          {tool.result !== undefined && (
            <div>
              <div className="mb-1 font-medium text-foreground/80">Output</div>
              <pre className="max-h-64 overflow-auto rounded-lg bg-muted p-2.5 font-mono text-xs text-foreground">
                {formatToolPayload(tool.result)}
              </pre>
            </div>
          )}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function ToolBlockView({
  tool,
  defaultOpen,
  onAuthComplete,
}: {
  tool: DisplayToolBlock;
  defaultOpen: boolean;
  onAuthComplete: AuthCompletionHandler;
}) {
  const authArgs =
    tool.toolName === REQUEST_AUTH_TOOL_NAME && tool.status !== "error"
      ? parseRequestAuthArgs(tool.args)
      : undefined;

  if (authArgs !== undefined) {
    return <AuthRequestCard args={authArgs} onComplete={onAuthComplete} />;
  }

  return (
    <Trace>
      <ToolTraceItem tool={tool} defaultOpen={defaultOpen} />
    </Trace>
  );
}

function AssistantBlockView({
  block,
  verbosity,
  onAuthComplete,
}: {
  block: AssistantBlock;
  verbosity: TranscriptVerbosity;
  onAuthComplete: AuthCompletionHandler;
}) {
  const expandTraces = verbosity === "verbose";

  switch (block.kind) {
    case "thinking":
      if (verbosity === "compact") {
        return null;
      }

      return (
        <Trace>
          <TraceCollapsible key={expandTraces ? "open" : "closed"} defaultOpen={expandTraces}>
            <TraceCollapsibleTrigger>
              <TraceLine {...(block.streaming ? { status: "running" as const } : {})}>
                <TraceIcon>
                  <BrainIcon className="size-3.5" />
                </TraceIcon>
                <TraceTitle>{block.streaming ? "Thinking…" : "Thought process"}</TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <div className="whitespace-pre-wrap text-xs">{block.text}</div>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      );
    case "tool":
      return (
        <ToolBlockView tool={block} defaultOpen={expandTraces} onAuthComplete={onAuthComplete} />
      );
    case "text":
      return <Markdown content={block.text} />;
    default: {
      const exhaustive: never = block;

      return exhaustive;
    }
  }
}

function RunningIndicator() {
  return (
    <Trace>
      <TraceLine status="running">
        <TraceIcon>
          <Spinner className="size-3.5" />
        </TraceIcon>
        <TraceTitle>Running…</TraceTitle>
      </TraceLine>
    </Trace>
  );
}

function UserMessageAttachments({
  attachments,
}: {
  attachments: readonly DisplayUserAttachment[];
}) {
  if (attachments.length === 0) {
    return null;
  }

  return (
    <div className="flex max-w-full flex-wrap justify-end gap-2">
      {attachments.map((attachment, index) => {
        if (attachment.kind === "image") {
          return (
            <a
              key={`image-${index}`}
              href={attachment.src}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-xl border border-border bg-muted"
            >
              <img
                src={attachment.src}
                alt={attachment.name ?? "Attached image"}
                className="max-h-56 max-w-64 object-cover"
              />
            </a>
          );
        }

        return (
          <Attachment key={`file-${index}-${attachment.name}`} size="sm">
            {attachment.href !== undefined && (
              <AttachmentTrigger
                render={<a href={attachment.href} target="_blank" rel="noreferrer" />}
              />
            )}
            <AttachmentMedia variant="icon">
              <FileTextIcon />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle className="text-foreground">{attachment.name}</AttachmentTitle>
              {attachment.sizeLabel !== undefined && (
                <AttachmentDescription>{attachment.sizeLabel}</AttachmentDescription>
              )}
            </AttachmentContent>
          </Attachment>
        );
      })}
    </div>
  );
}

export function SessionTranscript({
  session,
  items,
  onAuthComplete,
}: {
  session: SessionRecord;
  items: readonly DisplayItem[];
  onAuthComplete: AuthCompletionHandler;
}) {
  const { preferences } = usePreferences();

  if (items.length === 0 && session.status !== "running") {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <Empty className="max-w-md border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageSquareIcon />
            </EmptyMedia>
            <EmptyTitle>Start a conversation</EmptyTitle>
            <EmptyDescription>
              Send a message below to start a Pi session inside this profile.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  return (
    <MessageScrollerProvider>
      <MessageScroller className="flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
            {items.length === 0 && session.status === "running" && (
              <MessageScrollerItem>
                <Message align="start">
                  <MessageContent>
                    <RunningIndicator />
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            )}

            {items.map((item) => {
              if (item.kind === "user") {
                return (
                  <MessageScrollerItem key={item.id}>
                    <Message align="end">
                      <MessageContent className="items-end gap-2">
                        <UserMessageAttachments attachments={item.attachments} />
                        {item.text !== "" && (
                          <Bubble variant="secondary" align="end">
                            <BubbleContent className="whitespace-pre-wrap">
                              {item.text}
                            </BubbleContent>
                          </Bubble>
                        )}
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                );
              }

              const visibleBlocks =
                preferences.verbosity === "compact"
                  ? item.blocks.filter((block) => block.kind !== "thinking")
                  : item.blocks;

              if (visibleBlocks.length === 0 && !item.streaming) {
                return null;
              }

              return (
                <MessageScrollerItem key={item.id}>
                  <Message align="start">
                    <MessageContent className="gap-3">
                      {visibleBlocks.length === 0 ? (
                        <RunningIndicator />
                      ) : (
                        visibleBlocks.map((block, index) => (
                          <AssistantBlockView
                            key={
                              block.kind === "tool" ? block.toolCallId : `${block.kind}-${index}`
                            }
                            block={block}
                            verbosity={preferences.verbosity}
                            onAuthComplete={onAuthComplete}
                          />
                        ))
                      )}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              );
            })}

            {session.status === "error" && session.errorMessage !== null && (
              <MessageScrollerItem>
                <Alert variant="destructive">
                  <AlertCircleIcon className="size-4" />
                  <AlertTitle>Turn failed</AlertTitle>
                  <AlertDescription>{session.errorMessage}</AlertDescription>
                </Alert>
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}
