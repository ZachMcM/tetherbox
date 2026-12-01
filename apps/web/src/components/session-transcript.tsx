import { useEffect, useState } from "react";
import {
  AlertCircleIcon,
  BrainIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  FileTextIcon,
  MessageSquareIcon,
  PencilIcon,
  Undo2Icon,
  WrenchIcon,
} from "lucide-react";
import {
  ASK_QUESTIONNAIRE_TOOL_NAME,
  parseRenderUiArgs,
  REMOVE_INTEGRATION_TOOL_NAME,
  removeIntegrationArgsSchema,
  RENDER_UI_TOOL_NAME,
  REQUEST_SETUP_TOOL_NAME,
  requestSetupArgsSchema,
  type RunId,
  type SessionRecord,
} from "@tetherbox/core/app";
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
import { Button } from "@tetherbox/ui/components/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@tetherbox/ui/components/empty";
import { Message, MessageContent, MessageFooter } from "@tetherbox/ui/components/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@tetherbox/ui/components/message-scroller";
import { Spinner } from "@tetherbox/ui/components/spinner";
import { cn } from "@tetherbox/ui/lib/utils";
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
import { isPanelArtifact, parseArtifactTool } from "../lib/artifacts.ts";
import type { LiveTurnState } from "../lib/live/turn-state.ts";
import { TEXT_SIZE_CLASS, usePreferences, type TranscriptVerbosity } from "../lib/preferences.ts";
import {
  extractAssistantMarkdown,
  formatToolPayload,
  type AssistantBlock,
  type ChatCardState,
  type DisplayItem,
  type DisplayToolBlock,
  type DisplayUserAttachment,
} from "../lib/transcript.ts";
import { useSmoothText } from "../lib/use-smooth-text.ts";
import { ArtifactCard } from "./artifact-card.tsx";
import { InlineImageArtifact } from "./inline-image-artifact.tsx";
import { RemoveIntegrationCard, SetupRequestCard } from "./integration-request-cards.tsx";
import { GenerativeUiCard } from "./generative-ui.tsx";
import { Markdown } from "./markdown.tsx";
import { parseAskQuestionnaireArgs, QuestionnaireCard } from "./questionnaire-card.tsx";

type UserDisplayItem = Extract<DisplayItem, { kind: "user" }>;
export type UserMessageTarget = Pick<UserDisplayItem, "parentId" | "text" | "attachments">;

const MESSAGE_ACTIONS_CLASS =
  "gap-1 px-0 opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100 pointer-coarse:opacity-100";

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
  sessionId,
  tool,
  defaultOpen,
  activeArtifactId,
  onToggleArtifact,
  questionnaireRunId,
  reply,
}: {
  sessionId: string;
  tool: DisplayToolBlock;
  defaultOpen: boolean;
  activeArtifactId: string | null;
  onToggleArtifact: (artifactId: string) => void;
  questionnaireRunId: RunId | undefined;
  reply: ChatCardState;
}) {
  if (tool.toolName === REQUEST_SETUP_TOOL_NAME && tool.status !== "error") {
    const args = requestSetupArgsSchema.safeParse(tool.args);

    if (args.success) {
      return <SetupRequestCard args={args.data} reply={reply} />;
    }
  }

  if (tool.toolName === REMOVE_INTEGRATION_TOOL_NAME && tool.status !== "error") {
    const args = removeIntegrationArgsSchema.safeParse(tool.args);

    if (args.success) {
      return <RemoveIntegrationCard args={args.data} reply={reply} />;
    }
  }

  const renderUi =
    tool.toolName === RENDER_UI_TOOL_NAME && tool.status !== "error"
      ? parseRenderUiArgs(tool.args)
      : undefined;

  if (renderUi?.ok === true) {
    return <GenerativeUiCard title={renderUi.data.title} spec={renderUi.data.spec} />;
  }

  const artifact = parseArtifactTool(tool);

  if (artifact !== undefined) {
    if (!isPanelArtifact(artifact)) {
      return <InlineImageArtifact sessionId={sessionId} artifact={artifact} />;
    }

    return (
      <ArtifactCard
        artifact={artifact}
        active={activeArtifactId === artifact.id}
        onToggle={() => onToggleArtifact(artifact.id)}
      />
    );
  }

  const questionnaireArgs =
    tool.toolName === ASK_QUESTIONNAIRE_TOOL_NAME && tool.status !== "error"
      ? parseAskQuestionnaireArgs(tool.args)
      : undefined;

  if (questionnaireArgs !== undefined) {
    return (
      <QuestionnaireCard
        sessionId={sessionId}
        runId={questionnaireRunId}
        tool={tool}
        args={questionnaireArgs}
        reply={reply}
      />
    );
  }

  return (
    <Trace>
      <ToolTraceItem tool={tool} defaultOpen={defaultOpen} />
    </Trace>
  );
}

function AssistantText({
  text,
  streaming,
  className,
}: {
  text: string;
  streaming: boolean;
  className: string;
}) {
  const shown = useSmoothText(text, streaming);

  return (
    <div className={className}>
      <Markdown content={shown} />
    </div>
  );
}

function AssistantBlockView({
  sessionId,
  block,
  streaming,
  textSizeClass,
  verbosity,
  activeArtifactId,
  onToggleArtifact,
  questionnaireRunId,
  reply,
}: {
  sessionId: string;
  block: AssistantBlock;
  streaming: boolean;
  textSizeClass: string;
  verbosity: TranscriptVerbosity;
  activeArtifactId: string | null;
  onToggleArtifact: (artifactId: string) => void;
  questionnaireRunId: RunId | undefined;
  reply: ChatCardState;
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
        <ToolBlockView
          sessionId={sessionId}
          tool={block}
          defaultOpen={expandTraces}
          activeArtifactId={activeArtifactId}
          onToggleArtifact={onToggleArtifact}
          questionnaireRunId={questionnaireRunId}
          reply={reply}
        />
      );
    case "text":
      return <AssistantText text={block.text} streaming={streaming} className={textSizeClass} />;
    default: {
      const exhaustive: never = block;

      return exhaustive;
    }
  }
}

function CopyResponseButton({ markdown }: { markdown: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeout = setTimeout(() => setCopied(false), 2000);

    return () => clearTimeout(timeout);
  }, [copied]);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-copied={copied || undefined}
        aria-label={copied ? "Copied" : "Copy response"}
        title={copied ? "Copied" : "Copy response"}
        onClick={() => {
          void navigator.clipboard
            .writeText(markdown)
            .then(() => setCopied(true))
            .catch(() => undefined);
        }}
      >
        {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
}

function turnResponseMarkdown(items: readonly DisplayItem[], lastIndex: number): string {
  const turnStart = items.findLastIndex(
    (item, index) => index <= lastIndex && item.kind === "user",
  );
  const blocks = items
    .slice(turnStart + 1, lastIndex + 1)
    .flatMap((item) => (item.kind === "assistant" ? item.blocks : []));

  return extractAssistantMarkdown(blocks);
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
      {attachments.map((attachment) => {
        if (attachment.kind === "image") {
          return (
            <a
              key={attachment.id}
              href={attachment.src}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-xl border border-border bg-muted"
            >
              <img
                src={attachment.src}
                alt={attachment.name}
                className="max-h-56 max-w-64 object-cover"
              />
            </a>
          );
        }

        return (
          <Attachment key={attachment.id} className="w-64">
            <AttachmentTrigger
              render={<a href={attachment.href} target="_blank" rel="noreferrer" />}
            />
            <AttachmentMedia variant="icon">
              <FileTextIcon />
            </AttachmentMedia>
            <AttachmentContent>
              <AttachmentTitle className="text-foreground">{attachment.name}</AttachmentTitle>
              <AttachmentDescription>{attachment.sizeLabel}</AttachmentDescription>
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
  liveTurn,
  activeArtifactId,
  onToggleArtifact,
  canEditMessages,
  canSubmitCardReply,
  busy,
  onCardSubmit,
  onUndoMessage,
  onEditMessage,
}: {
  session: SessionRecord;
  items: readonly DisplayItem[];
  liveTurn: Pick<LiveTurnState, "runId" | "waitingQuestionnaires"> | undefined;
  activeArtifactId: string | null;
  onToggleArtifact: (artifactId: string) => void;
  canEditMessages: boolean;
  canSubmitCardReply: boolean;
  busy: boolean;
  onCardSubmit: ChatCardState["onSubmit"];
  onUndoMessage: (item: UserMessageTarget) => void;
  onEditMessage: (item: UserMessageTarget) => void;
}) {
  const { preferences } = usePreferences();
  const textSizeClass = TEXT_SIZE_CLASS[preferences.textSize];

  if (items.length === 0 && session.status !== "running") {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <Empty className="max-w-md">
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

            {items.map((item, itemIndex) => {
              if (item.kind === "user") {
                return (
                  <MessageScrollerItem key={item.id}>
                    <Message align="end">
                      <MessageContent className="items-end gap-2">
                        <UserMessageAttachments attachments={item.attachments} />
                        {item.text !== "" && (
                          <Bubble variant="secondary" align="end">
                            <BubbleContent
                              className={cn(
                                "whitespace-pre-wrap",
                                textSizeClass,
                                "leading-relaxed",
                              )}
                            >
                              {item.text}
                            </BubbleContent>
                          </Bubble>
                        )}
                        {canEditMessages && (
                          <MessageFooter className={MESSAGE_ACTIONS_CLASS}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              disabled={busy}
                              aria-label="Edit message"
                              title="Edit message"
                              onClick={() => onEditMessage(item)}
                            >
                              <PencilIcon className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              disabled={busy}
                              aria-label="Undo message"
                              title="Undo message"
                              onClick={() => onUndoMessage(item)}
                            >
                              <Undo2Icon className="size-3.5" />
                            </Button>
                          </MessageFooter>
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

              const streaming = item.streaming === true;
              const nextItem = items[itemIndex + 1];
              const endsTurn =
                !streaming &&
                (nextItem === undefined ? session.status !== "running" : nextItem.kind === "user");
              const markdown = endsTurn ? turnResponseMarkdown(items, itemIndex) : "";

              if (visibleBlocks.length === 0 && !streaming && markdown === "") {
                return null;
              }

              const reply: ChatCardState = {
                nextUserMessage: items
                  .slice(itemIndex + 1)
                  .find((candidate): candidate is UserDisplayItem => candidate.kind === "user")
                  ?.text,
                disabled: busy || !canEditMessages || !canSubmitCardReply,
                onSubmit: onCardSubmit,
              };

              return (
                <MessageScrollerItem key={item.id}>
                  <Message align="start">
                    <MessageContent className="gap-3">
                      {streaming && visibleBlocks.length === 0 && <RunningIndicator />}
                      {visibleBlocks.map((block, index) => (
                        <AssistantBlockView
                          key={block.kind === "tool" ? block.toolCallId : `${block.kind}-${index}`}
                          sessionId={session.id}
                          block={block}
                          streaming={streaming}
                          textSizeClass={textSizeClass}
                          verbosity={preferences.verbosity}
                          activeArtifactId={activeArtifactId}
                          onToggleArtifact={onToggleArtifact}
                          questionnaireRunId={
                            block.kind === "tool" &&
                            block.status === "running" &&
                            liveTurn?.waitingQuestionnaires.has(block.toolCallId)
                              ? liveTurn.runId
                              : undefined
                          }
                          reply={reply}
                        />
                      ))}
                      {markdown !== "" && (
                        <MessageFooter
                          className={cn(MESSAGE_ACTIONS_CLASS, "has-data-copied:opacity-100")}
                        >
                          <CopyResponseButton markdown={markdown} />
                        </MessageFooter>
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
