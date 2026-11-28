import { useEffect, useState, type KeyboardEvent } from "react";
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
  REQUEST_AUTH_TOOL_NAME,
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
import { Textarea } from "@tetherbox/ui/components/textarea";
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
import { parseArtifactTool } from "../lib/artifacts.ts";
import {
  isSendShortcutEvent,
  usePreferences,
  type TranscriptVerbosity,
} from "../lib/preferences.ts";
import {
  extractAssistantMarkdown,
  formatToolPayload,
  type AssistantBlock,
  type DisplayItem,
  type DisplayToolBlock,
  type DisplayUserAttachment,
} from "../lib/transcript.ts";
import { ArtifactCard } from "./artifact-card.tsx";
import {
  AuthRequestCard,
  parseRequestAuthArgs,
  type AuthCompletionHandler,
} from "./auth-request-card.tsx";
import { GenerativeUiCard } from "./generative-ui.tsx";
import { Markdown } from "./markdown.tsx";
import {
  parseAskQuestionnaireArgs,
  QuestionnaireCard,
  type QuestionnaireSubmitHandler,
} from "./questionnaire-card.tsx";

type UserDisplayItem = Extract<DisplayItem, { kind: "user" }>;

interface QuestionnaireState {
  answerText: string | undefined;
  disabled: boolean;
  onSubmit: QuestionnaireSubmitHandler;
}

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
  tool,
  defaultOpen,
  activeArtifactId,
  onOpenArtifact,
  onAuthComplete,
  questionnaire,
}: {
  tool: DisplayToolBlock;
  defaultOpen: boolean;
  activeArtifactId: string | null;
  onOpenArtifact: (artifactId: string) => void;
  onAuthComplete: AuthCompletionHandler;
  questionnaire: QuestionnaireState;
}) {
  const authArgs =
    tool.toolName === REQUEST_AUTH_TOOL_NAME && tool.status !== "error"
      ? parseRequestAuthArgs(tool.args)
      : undefined;

  if (authArgs !== undefined) {
    return <AuthRequestCard args={authArgs} onComplete={onAuthComplete} />;
  }

  const artifact = parseArtifactTool(tool);

  if (artifact?.kind === "ui" && artifact.placement === "inline") {
    return (
      <GenerativeUiCard
        title={artifact.title}
        spec={artifact.spec}
        active={activeArtifactId === artifact.id}
        onOpenInPanel={() => onOpenArtifact(artifact.id)}
      />
    );
  }

  if (artifact !== undefined) {
    return (
      <ArtifactCard
        artifact={artifact}
        active={activeArtifactId === artifact.id}
        onOpen={() => onOpenArtifact(artifact.id)}
      />
    );
  }

  const questionnaireArgs =
    tool.toolName === ASK_QUESTIONNAIRE_TOOL_NAME && tool.status !== "error"
      ? parseAskQuestionnaireArgs(tool.args)
      : undefined;

  if (questionnaireArgs !== undefined) {
    return <QuestionnaireCard args={questionnaireArgs} {...questionnaire} />;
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
  activeArtifactId,
  onOpenArtifact,
  onAuthComplete,
  questionnaire,
}: {
  block: AssistantBlock;
  verbosity: TranscriptVerbosity;
  activeArtifactId: string | null;
  onOpenArtifact: (artifactId: string) => void;
  onAuthComplete: AuthCompletionHandler;
  questionnaire: QuestionnaireState;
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
          tool={block}
          defaultOpen={expandTraces}
          activeArtifactId={activeArtifactId}
          onOpenArtifact={onOpenArtifact}
          onAuthComplete={onAuthComplete}
          questionnaire={questionnaire}
        />
      );
    case "text":
      return <Markdown content={block.text} />;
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
          <Attachment key={attachment.id} size="sm">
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

function InlineEditMessage({
  initialText,
  allowEmpty,
  disabled,
  onCancel,
  onSave,
}: {
  initialText: string;
  allowEmpty: boolean;
  disabled: boolean;
  onCancel: () => void;
  onSave: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initialText);
  const { preferences } = usePreferences();
  const trimmed = draft.trim();
  const canSave = !disabled && (trimmed !== "" || allowEmpty);

  const submit = async () => {
    if (!canSave) {
      return;
    }

    try {
      await onSave(trimmed);
    } catch {
      return;
    }

    onCancel();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();

      return;
    }

    if (isSendShortcutEvent(event, preferences.sendShortcut)) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className="w-full max-w-xl space-y-2 rounded-xl border border-border bg-card p-3">
      <Textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        rows={3}
        autoFocus
        disabled={disabled}
        className="min-h-20 resize-y"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={disabled}>
          Cancel
        </Button>
        <Button type="button" size="sm" onClick={() => void submit()} disabled={!canSave}>
          Send
        </Button>
      </div>
    </div>
  );
}

export function SessionTranscript({
  session,
  items,
  activeArtifactId,
  onOpenArtifact,
  canEditMessages,
  busy,
  onAuthComplete,
  onQuestionnaireSubmit,
  onUndoMessage,
  onEditMessage,
}: {
  session: SessionRecord;
  items: readonly DisplayItem[];
  activeArtifactId: string | null;
  onOpenArtifact: (artifactId: string) => void;
  canEditMessages: boolean;
  busy: boolean;
  onAuthComplete: AuthCompletionHandler;
  onQuestionnaireSubmit: QuestionnaireSubmitHandler;
  onUndoMessage: (item: Pick<UserDisplayItem, "id" | "parentId" | "text">) => void;
  onEditMessage: (
    item: Pick<UserDisplayItem, "id" | "parentId" | "attachments">,
    nextText: string,
  ) => Promise<void>;
}) {
  const { preferences } = usePreferences();
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);

  useEffect(() => {
    if (!canEditMessages) {
      setEditingMessageId(null);
    }
  }, [canEditMessages]);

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

            {items.map((item, itemIndex) => {
              if (item.kind === "user") {
                const isEditing = canEditMessages && editingMessageId === item.id;

                return (
                  <MessageScrollerItem key={item.id}>
                    <Message align="end">
                      <MessageContent className="items-end gap-2">
                        {isEditing ? (
                          <InlineEditMessage
                            initialText={item.text}
                            allowEmpty={item.attachments.length > 0}
                            disabled={busy}
                            onCancel={() => setEditingMessageId(null)}
                            onSave={(nextText) => onEditMessage(item, nextText)}
                          />
                        ) : (
                          <>
                            <UserMessageAttachments attachments={item.attachments} />
                            {item.text !== "" && (
                              <Bubble variant="secondary" align="end">
                                <BubbleContent className="whitespace-pre-wrap">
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
                                  onClick={() => setEditingMessageId(item.id)}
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
                          </>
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

              const questionnaire: QuestionnaireState = {
                answerText: items
                  .slice(itemIndex + 1)
                  .find((candidate): candidate is UserDisplayItem => candidate.kind === "user")
                  ?.text,
                disabled: busy || !canEditMessages,
                onSubmit: onQuestionnaireSubmit,
              };
              const markdown = !item.streaming ? extractAssistantMarkdown(item.blocks) : "";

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
                            activeArtifactId={activeArtifactId}
                            onOpenArtifact={onOpenArtifact}
                            onAuthComplete={onAuthComplete}
                            questionnaire={questionnaire}
                          />
                        ))
                      )}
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
