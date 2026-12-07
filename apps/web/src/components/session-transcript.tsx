import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircleIcon,
  CheckIcon,
  CopyIcon,
  FileTextIcon,
  MessageSquareIcon,
  PencilIcon,
  Undo2Icon,
} from "lucide-react";
import {
  ASK_QUESTIONS_TOOL_NAME,
  askQuestionsArgsSchema,
  formatRunError,
  parseRenderUiArgs,
  REMOVE_INTEGRATION_TOOL_NAME,
  removeIntegrationArgsSchema,
  RENDER_UI_TOOL_NAME,
  REQUEST_SETUP_TOOL_NAME,
  requestSetupArgsSchema,
  type AskQuestionsArgs,
  type RemoveIntegrationArgs,
  type RenderUiArgs,
  type RequestSetupArgs,
  type RunError,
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
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@tetherbox/ui/components/trace";
import { isPanelArtifact, parseArtifactTool, type SessionArtifact } from "../lib/artifacts.ts";
import type { SettingsTab } from "./settings/types.ts";
import { TEXT_SIZE_CLASS, usePreferences, type ToolCallDisplayMode } from "../lib/preferences.ts";
import {
  extractAssistantMarkdown,
  type AssistantBlock,
  type ChatCardState,
  type DisplayItem,
  type DisplayToolBlock,
  type DisplayUserAttachment,
} from "../lib/transcript.ts";
import { useSmoothText } from "../lib/use-smooth-text.ts";
import { ArtifactCard } from "./artifact-card.tsx";
import { InlineImageArtifact } from "./inline-image-artifact.tsx";
import {
  RemoveIntegrationCard,
  SetupRequestCard,
  useSetupTurnAutoContinue,
  type SetupTurnAutoContinue,
} from "./integration-request-cards.tsx";
import { GenerativeUiCard } from "./generative-ui.tsx";
import { Markdown } from "./markdown.tsx";
import { ThinkingTrace, ToolTrace } from "./transcript-traces.tsx";

type UserDisplayItem = Extract<DisplayItem, { kind: "user" }>;
export type UserMessageTarget = Pick<UserDisplayItem, "parentId" | "text" | "attachments">;

const MESSAGE_ACTIONS_CLASS =
  "gap-1 px-0 opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100 pointer-coarse:opacity-100";

type ToolView =
  | { kind: "setup"; args: RequestSetupArgs }
  | { kind: "remove-integration"; args: RemoveIntegrationArgs }
  | { kind: "render-ui"; args: RenderUiArgs }
  | { kind: "artifact"; artifact: SessionArtifact }
  | { kind: "questions"; args: AskQuestionsArgs }
  | { kind: "trace" };

function resolveToolView(tool: DisplayToolBlock): ToolView {
  if (tool.status === "error") {
    return { kind: "trace" };
  }

  if (tool.toolName === REQUEST_SETUP_TOOL_NAME) {
    const args = requestSetupArgsSchema.safeParse(tool.args);

    if (args.success) {
      return { kind: "setup", args: args.data };
    }
  }

  if (tool.toolName === REMOVE_INTEGRATION_TOOL_NAME) {
    const args = removeIntegrationArgsSchema.safeParse(tool.args);

    if (args.success) {
      return { kind: "remove-integration", args: args.data };
    }
  }

  if (tool.toolName === RENDER_UI_TOOL_NAME) {
    const renderUi = parseRenderUiArgs(tool.args);

    if (renderUi.ok) {
      return { kind: "render-ui", args: renderUi.data };
    }
  }

  const artifact = parseArtifactTool(tool);

  if (artifact !== undefined) {
    return { kind: "artifact", artifact };
  }

  if (tool.toolName === ASK_QUESTIONS_TOOL_NAME) {
    const questions = askQuestionsArgsSchema.safeParse(tool.args);

    if (questions.success) {
      return { kind: "questions", args: questions.data };
    }
  }

  return { kind: "trace" };
}

function isBlockVisible(
  block: AssistantBlock,
  mode: ToolCallDisplayMode,
  endsTurn: boolean,
): boolean {
  switch (block.kind) {
    case "thinking":
      return mode === "show-all" || mode === "hide-successful";
    case "text":
      return mode !== "zen" || endsTurn;
    case "tool": {
      if (resolveToolView(block).kind !== "trace" || block.status === "error") {
        return true;
      }

      switch (mode) {
        case "show-all":
          return true;
        case "hide-successful":
          return block.status === "running";
        case "hide-all":
        case "zen":
          return false;
        default: {
          const exhaustive: never = mode;

          return exhaustive;
        }
      }
    }
    default: {
      const exhaustive: never = block;

      return exhaustive;
    }
  }
}

function QuestionsMessage({
  args,
  textSizeClass,
}: {
  args: AskQuestionsArgs;
  textSizeClass: string;
}) {
  return (
    <div className={cn("space-y-3 leading-relaxed text-foreground", textSizeClass)}>
      {args.title !== undefined && <p className="font-medium">{args.title}</p>}
      {args.questions.map((question) => (
        <div key={question.id} className="space-y-1.5">
          <p>{question.title}</p>
          {question.description !== undefined && (
            <p className="text-muted-foreground">{question.description}</p>
          )}
          {(question.kind === "single" || question.kind === "multiple") && (
            <ul className="list-disc space-y-1 pl-5">
              {question.options.map((option) => (
                <li key={option.value}>
                  <span>{option.label}</span>
                  {option.description !== undefined && (
                    <span className="text-muted-foreground"> — {option.description}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

function ToolBlockView({
  sessionId,
  tool,
  turnRunning,
  textSizeClass,
  activeArtifactId,
  onToggleArtifact,
  setupAutoContinue,
  reply,
}: {
  sessionId: string;
  tool: DisplayToolBlock;
  turnRunning: boolean;
  textSizeClass: string;
  activeArtifactId: string | null;
  onToggleArtifact: (artifactId: string) => void;
  setupAutoContinue: SetupTurnAutoContinue;
  reply: ChatCardState;
}) {
  const view = resolveToolView(tool);

  switch (view.kind) {
    case "setup":
      return (
        <SetupRequestCard
          toolCallId={tool.toolCallId}
          turnRunning={turnRunning}
          args={view.args}
          reply={reply}
          autoContinue={setupAutoContinue}
        />
      );
    case "remove-integration":
      return <RemoveIntegrationCard args={view.args} reply={reply} />;
    case "render-ui":
      return <GenerativeUiCard title={view.args.title} spec={view.args.spec} />;
    case "artifact":
      return isPanelArtifact(view.artifact) ? (
        <ArtifactCard
          artifact={view.artifact}
          active={activeArtifactId === view.artifact.id}
          onToggle={() => onToggleArtifact(view.artifact.id)}
        />
      ) : (
        <InlineImageArtifact sessionId={sessionId} artifact={view.artifact} />
      );
    case "questions":
      return <QuestionsMessage args={view.args} textSizeClass={textSizeClass} />;
    case "trace":
      return <ToolTrace sessionId={sessionId} tool={tool} />;
    default: {
      const exhaustive: never = view;

      return exhaustive;
    }
  }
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
  turnRunning,
  textSizeClass,
  activeArtifactId,
  onToggleArtifact,
  setupAutoContinue,
  reply,
}: {
  sessionId: string;
  block: AssistantBlock;
  streaming: boolean;
  turnRunning: boolean;
  textSizeClass: string;
  activeArtifactId: string | null;
  onToggleArtifact: (artifactId: string) => void;
  setupAutoContinue: SetupTurnAutoContinue;
  reply: ChatCardState;
}) {
  switch (block.kind) {
    case "thinking":
      return <ThinkingTrace sessionId={sessionId} block={block} />;
    case "tool":
      return (
        <ToolBlockView
          sessionId={sessionId}
          tool={block}
          turnRunning={turnRunning}
          textSizeClass={textSizeClass}
          activeArtifactId={activeArtifactId}
          onToggleArtifact={onToggleArtifact}
          setupAutoContinue={setupAutoContinue}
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

function AssistantMessageItem({
  turnId,
  sessionId,
  blocks,
  visibleBlocks,
  streaming,
  turnRunning,
  showRunningIndicator,
  markdown,
  textSizeClass,
  activeArtifactId,
  onToggleArtifact,
  reply,
}: {
  turnId: string;
  sessionId: string;
  blocks: readonly AssistantBlock[];
  visibleBlocks: readonly AssistantBlock[];
  streaming: boolean;
  turnRunning: boolean;
  showRunningIndicator: boolean;
  markdown: string;
  textSizeClass: string;
  activeArtifactId: string | null;
  onToggleArtifact: (artifactId: string) => void;
  reply: ChatCardState;
}) {
  const setupToolCallIds = useMemo(
    () =>
      blocks.flatMap((block) => {
        if (block.kind !== "tool") {
          return [];
        }

        const view = resolveToolView(block);

        return view.kind === "setup" ? [block.toolCallId] : [];
      }),
    [blocks],
  );
  const setupAutoContinue = useSetupTurnAutoContinue({
    turnId,
    toolCallIds: setupToolCallIds,
    reply,
  });

  return (
    <MessageScrollerItem>
      <Message align="start">
        <MessageContent className="gap-3">
          {visibleBlocks.map((block, index) => (
            <AssistantBlockView
              key={
                block.kind === "tool"
                  ? block.toolCallId
                  : block.kind === "thinking"
                    ? block.id
                    : `${block.kind}-${index}`
              }
              sessionId={sessionId}
              block={block}
              streaming={streaming}
              turnRunning={turnRunning}
              textSizeClass={textSizeClass}
              activeArtifactId={activeArtifactId}
              onToggleArtifact={onToggleArtifact}
              setupAutoContinue={setupAutoContinue}
              reply={reply}
            />
          ))}
          {showRunningIndicator && <RunningIndicator />}
          {markdown !== "" && (
            <MessageFooter className={cn(MESSAGE_ACTIONS_CLASS, "has-data-copied:opacity-100")}>
              <CopyResponseButton markdown={markdown} />
            </MessageFooter>
          )}
        </MessageContent>
      </Message>
    </MessageScrollerItem>
  );
}

export function SessionTranscript({
  session,
  items,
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
  const toolCallDisplay = preferences.toolCallDisplay;
  const hasSessionError =
    session.status === "error" && (session.error !== null || session.errorMessage !== null);

  if (items.length === 0 && session.status !== "running" && !hasSessionError) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <Empty className="max-w-md">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageSquareIcon />
            </EmptyMedia>
            <EmptyTitle>Start a conversation</EmptyTitle>
            <EmptyDescription>
              Send a message below to start a Pi session with this bot.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  return (
    <MessageScrollerProvider autoScroll>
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

              const streaming = item.streaming === true;
              const nextItem = items[itemIndex + 1];
              const endsTurn =
                !streaming &&
                (nextItem === undefined ? session.status !== "running" : nextItem.kind === "user");
              const visibleBlocks = item.blocks.filter((block) =>
                isBlockVisible(block, toolCallDisplay, endsTurn),
              );
              const hasVisibleRunningBlock = visibleBlocks.some(
                (block) =>
                  (block.kind === "thinking" && block.streaming === true) ||
                  (block.kind === "tool" && block.status === "running"),
              );
              const showRunningIndicator =
                (streaming && visibleBlocks.length === 0) ||
                (nextItem === undefined &&
                  session.status === "running" &&
                  !streaming &&
                  !hasVisibleRunningBlock);
              const markdown = endsTurn
                ? toolCallDisplay === "zen"
                  ? extractAssistantMarkdown(visibleBlocks)
                  : turnResponseMarkdown(items, itemIndex)
                : "";

              if (visibleBlocks.length === 0 && !showRunningIndicator && markdown === "") {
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
              const turnRunning =
                reply.nextUserMessage === undefined && (streaming || session.status === "running");

              return (
                <AssistantMessageItem
                  key={item.id}
                  turnId={item.id}
                  sessionId={session.id}
                  blocks={item.blocks}
                  visibleBlocks={visibleBlocks}
                  streaming={streaming}
                  turnRunning={turnRunning}
                  showRunningIndicator={showRunningIndicator}
                  markdown={markdown}
                  textSizeClass={textSizeClass}
                  activeArtifactId={activeArtifactId}
                  onToggleArtifact={onToggleArtifact}
                  reply={reply}
                />
              );
            })}

            {hasSessionError && (
              <RunErrorAlert error={session.error} errorMessage={session.errorMessage} />
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

function runErrorAction(error: RunError): { label: string; tab: SettingsTab } | undefined {
  switch (error.kind) {
    case "provider_auth_expired":
      return { label: "Reconnect in Models & Providers", tab: "providers" };
    case "provider_auth_missing":
    case "provider_auth_rejected":
    case "model_not_configured":
    case "model_unavailable":
      return { label: "Open Models & Providers", tab: "providers" };
    case "bot_not_loaded":
      return { label: "Open Bots", tab: "bots" };
    case "provider_billing":
    case "rate_limited":
    case "context_length_exceeded":
    case "provider_unavailable":
    case "provider_unreachable":
    case "turn_timed_out":
    case "agent_crashed":
    case "daemon_restarted":
    case "unknown":
      return undefined;
    default: {
      const exhaustive: never = error;

      return exhaustive;
    }
  }
}

function RunErrorAlert({
  error,
  errorMessage,
}: {
  error: RunError | null;
  errorMessage: string | null;
}) {
  const description = error !== null ? formatRunError(error) : errorMessage;
  const action = error !== null ? runErrorAction(error) : undefined;

  return (
    <MessageScrollerItem>
      <Alert variant="destructive">
        <AlertCircleIcon className="size-4" />
        <AlertTitle>Turn failed</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>{description}</p>
          {action !== undefined && (
            <Button
              size="sm"
              variant="outline"
              nativeButton={false}
              render={<Link to="/settings/$tab" params={{ tab: action.tab }} />}
            >
              {action.label}
            </Button>
          )}
        </AlertDescription>
      </Alert>
    </MessageScrollerItem>
  );
}
