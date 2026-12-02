import {
  parseQuestionnaireResponse,
  type AskQuestionsArgs,
  type ParsedQuestionnaireAnswer,
} from "@tetherbox/core/app";
import { ListChecksIcon } from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import type { ChatCardState, DisplayToolBlock } from "../lib/transcript.ts";
import { parseLegacyQuestionnaireResult } from "./question-tray.tsx";

function AnsweredSummary({ answers }: { answers: ParsedQuestionnaireAnswer[] }) {
  return (
    <dl className="space-y-2 text-xs">
      {answers.map((entry) => (
        <div key={entry.questionId} className="space-y-0.5">
          <dt className="font-medium text-muted-foreground">{entry.title}</dt>
          <dd className="text-foreground">{entry.answer}</dd>
        </div>
      ))}
    </dl>
  );
}

function QuestionsSummary({ args }: { args: AskQuestionsArgs }) {
  return (
    <div className="space-y-3 text-sm">
      {args.questions.map((question) => (
        <div key={question.id} className="space-y-1">
          <p className="font-medium text-foreground">{question.title}</p>
          {question.description !== undefined && (
            <p className="text-xs text-muted-foreground">{question.description}</p>
          )}
          {(question.kind === "single" || question.kind === "multiple") && (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
              {question.options.map((option) => (
                <li key={option.value}>{option.label}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export function QuestionnaireCard({
  tool,
  args,
  reply,
  onReopenTray,
}: {
  tool: DisplayToolBlock;
  args: AskQuestionsArgs;
  reply: ChatCardState;
  onReopenTray?: () => void;
}) {
  const parsedReply =
    reply.nextUserMessage === undefined
      ? undefined
      : parseQuestionnaireResponse(args, reply.nextUserMessage);
  const answers = parsedReply ?? parseLegacyQuestionnaireResult(args, tool.result);
  const answered = answers !== undefined || reply.nextUserMessage !== undefined;

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground">
          <ListChecksIcon className="size-3.5 shrink-0" />
          <span className="truncate">{args.title ?? "Questions"}</span>
        </div>
        {answered ? (
          <StatusBadge status="success">Answered</StatusBadge>
        ) : onReopenTray !== undefined ? (
          <Button type="button" variant="outline" size="xs" onClick={onReopenTray}>
            Answer
          </Button>
        ) : null}
      </div>

      {answers !== undefined ? (
        <AnsweredSummary answers={answers} />
      ) : (
        <QuestionsSummary args={args} />
      )}
    </div>
  );
}
