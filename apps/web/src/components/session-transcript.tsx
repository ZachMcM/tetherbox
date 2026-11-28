import { useEffect, useState, type KeyboardEvent } from "react";
import {
  AlertCircleIcon,
  BrainIcon,
  CheckCircle2Icon,
  CheckIcon,
  CopyIcon,
  MessageSquareIcon,
  PencilIcon,
  Undo2Icon,
  WrenchIcon,
} from "lucide-react";
import {
  ASK_QUESTIONNAIRE_TOOL_NAME,
  parseQuestionnaireResponse,
  REQUEST_AUTH_TOOL_NAME,
  type ParsedQuestionnaireAnswer,
  type SessionRecord,
} from "@tetherbox/core/app";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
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
} from "../lib/transcript.ts";
import {
  AuthRequestCard,
  parseRequestAuthArgs,
  type AuthCompletionHandler,
} from "./auth-request-card.tsx";
import { Markdown } from "./markdown.tsx";
import {
  parseAskQuestionnaireArgs,
  QuestionnaireCard,
  type QuestionnaireSubmitHandler,
} from "./questionnaire-card.tsx";

type UserDisplayItem = Extract<DisplayItem, { kind: "user" }>;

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
  questionnaireAnswered,
  questionnaireAnswers,
  questionnaireDisabled,
  onQuestionnaireSubmit,
}: {
  tool: DisplayToolBlock;
  defaultOpen: boolean;
  onAuthComplete: AuthCompletionHandler;
  questionnaireAnswered: boolean;
  questionnaireAnswers?: readonly ParsedQuestionnaireAnswer[] | undefined;
  questionnaireDisabled: boolean;
  onQuestionnaireSubmit: QuestionnaireSubmitHandler;
}) {
  const authArgs =
    tool.toolName === REQUEST_AUTH_TOOL_NAME && tool.status !== "error"
      ? parseRequestAuthArgs(tool.args)
      : undefined;

  if (authArgs !== undefined) {
    return <AuthRequestCard args={authArgs} onComplete={onAuthComplete} />;
  }

  const questionnaireArgs =
    tool.toolName === ASK_QUESTIONNAIRE_TOOL_NAME && tool.status !== "error"
      ? parseAskQuestionnaireArgs(tool.args)
      : undefined;

  if (questionnaireArgs !== undefined) {
    return (
      <QuestionnaireCard
        args={questionnaireArgs}
        answered={questionnaireAnswered}
        parsedAnswers={questionnaireAnswers}
        disabled={questionnaireDisabled}
        onSubmit={onQuestionnaireSubmit}
      />
    );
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
  questionnaireAnswered,
  questionnaireAnswers,
  questionnaireDisabled,
  onQuestionnaireSubmit,
}: {
  block: AssistantBlock;
  verbosity: TranscriptVerbosity;
  onAuthComplete: AuthCompletionHandler;
  questionnaireAnswered: boolean;
  questionnaireAnswers?: readonly ParsedQuestionnaireAnswer[] | undefined;
  questionnaireDisabled: boolean;
  onQuestionnaireSubmit: QuestionnaireSubmitHandler;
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
          onAuthComplete={onAuthComplete}
          questionnaireAnswered={questionnaireAnswered}
          questionnaireAnswers={questionnaireAnswers}
          questionnaireDisabled={questionnaireDisabled}
          onQuestionnaireSubmit={onQuestionnaireSubmit}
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

function InlineEditMessage({
  initialText,
  disabled,
  onCancel,
  onSave,
}: {
  initialText: string;
  disabled: boolean;
  onCancel: () => void;
  onSave: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initialText);
  const [saving, setSaving] = useState(false);
  const { preferences } = usePreferences();
  const trimmed = draft.trim();

  const submit = async () => {
    if (trimmed === "" || disabled || saving) {
      return;
    }

    setSaving(true);

    try {
      await onSave(trimmed);
      onCancel();
    } catch {
      // Keep the editor open so the user can retry or cancel.
    } finally {
      setSaving(false);
    }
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
        disabled={disabled || saving}
        className="min-h-20 resize-y"
      />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onCancel}
          disabled={disabled || saving}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => void submit()}
          disabled={disabled || saving || trimmed === ""}
        >
          {saving ? "Sending…" : "Send"}
        </Button>
      </div>
    </div>
  );
}

export function SessionTranscript({
  session,
  items,
  canEditMessages,
  busy = false,
  onAuthComplete,
  onQuestionnaireSubmit,
  onUndoMessage,
  onEditMessage,
}: {
  session: SessionRecord;
  items: readonly DisplayItem[];
  canEditMessages: boolean;
  busy?: boolean;
  onAuthComplete: AuthCompletionHandler;
  onQuestionnaireSubmit: QuestionnaireSubmitHandler;
  onUndoMessage: (item: Pick<UserDisplayItem, "id" | "parentId" | "text">) => void;
  onEditMessage: (
    item: Pick<UserDisplayItem, "id" | "parentId">,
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
                      <MessageContent>
                        {isEditing ? (
                          <InlineEditMessage
                            initialText={item.text}
                            disabled={busy}
                            onCancel={() => setEditingMessageId(null)}
                            onSave={(nextText) => onEditMessage(item, nextText)}
                          />
                        ) : (
                          <>
                            <Bubble variant="secondary" align="end">
                              <BubbleContent className="whitespace-pre-wrap">
                                {item.text}
                              </BubbleContent>
                            </Bubble>
                            {canEditMessages && item.persisted && (
                              <MessageFooter className="gap-1 px-0 opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100 pointer-coarse:opacity-100">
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

              const nextUserItem = items
                .slice(itemIndex + 1)
                .find((candidate): candidate is UserDisplayItem => candidate.kind === "user");
              const questionnaireAnswered = nextUserItem !== undefined;
              const questionnaireAnswers =
                nextUserItem !== undefined
                  ? parseQuestionnaireResponse(nextUserItem.text)
                  : undefined;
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
                            onAuthComplete={onAuthComplete}
                            questionnaireAnswered={questionnaireAnswered}
                            questionnaireAnswers={questionnaireAnswers}
                            questionnaireDisabled={busy || !canEditMessages}
                            onQuestionnaireSubmit={onQuestionnaireSubmit}
                          />
                        ))
                      )}
                      {markdown !== "" && (
                        <MessageFooter className="gap-1 px-0 opacity-0 transition-opacity group-focus-within/message:opacity-100 group-hover/message:opacity-100 has-data-copied:opacity-100 pointer-coarse:opacity-100">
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
