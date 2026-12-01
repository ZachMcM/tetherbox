import type { FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  askQuestionnaireArgsSchema,
  parseQuestionnaireResponse,
  formatQuestionnaireResponse,
  questionnaireResultSchema,
  summarizeQuestionnaireAnswers,
  type AskQuestionnaireArgs,
  type ParsedQuestionnaireAnswer,
  type QuestionnaireAnswers,
  type QuestionnaireQuestion,
  type QuestionnaireReply,
  type RunId,
} from "@tetherbox/core/app";
import { ListChecksIcon } from "lucide-react";
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireDescription,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireNext,
  QuestionnairePrevious,
  QuestionnaireProgress,
  QuestionnaireSkip,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@tetherbox/ui/components/questionnaire";
import { StatusBadge } from "@tetherbox/ui/components/status-badge";
import { appClient, expectOk } from "../lib/api.ts";
import { formatToolPayload, type ChatCardState, type DisplayToolBlock } from "../lib/transcript.ts";

export function parseAskQuestionnaireArgs(args: unknown): AskQuestionnaireArgs | undefined {
  const parsed = askQuestionnaireArgsSchema.safeParse(args);

  return parsed.success ? parsed.data : undefined;
}

function parseQuestionnaireResult(args: AskQuestionnaireArgs, resultText: string) {
  try {
    const result = questionnaireResultSchema.safeParse(JSON.parse(resultText));

    return result.success ? summarizeQuestionnaireAnswers(args, result.data.answers) : undefined;
  } catch {
    return undefined;
  }
}

function QuestionBody({ question }: { question: QuestionnaireQuestion }) {
  switch (question.kind) {
    case "single":
    case "multiple":
      return (
        <>
          <QuestionnaireChoices>
            {question.options.map((option) => (
              <QuestionnaireChoice key={option.value} value={option.value}>
                <span>{option.label}</span>
                {option.description !== undefined && (
                  <QuestionnaireChoiceDescription>
                    {option.description}
                  </QuestionnaireChoiceDescription>
                )}
              </QuestionnaireChoice>
            ))}
          </QuestionnaireChoices>
          {question.allowOther === true && (
            <QuestionnaireInput
              placeholder={question.otherPlaceholder ?? "Other (type your own answer)…"}
            />
          )}
        </>
      );
    case "text":
      return <QuestionnaireInput placeholder={question.placeholder ?? "Type your answer…"} />;
    default: {
      const exhaustive: never = question;

      return exhaustive;
    }
  }
}

function AnsweredSummary({
  args,
  answers,
}: {
  args: AskQuestionnaireArgs;
  answers: ParsedQuestionnaireAnswer[];
}) {
  return (
    <dl className="space-y-2 text-xs">
      {answers.map((entry, index) => (
        <div key={args.questions[index]?.id ?? index} className="space-y-0.5">
          <dt className="font-medium text-muted-foreground">{entry.title}</dt>
          <dd className="text-foreground">{entry.answer}</dd>
        </div>
      ))}
    </dl>
  );
}

function QuestionnaireForm({
  args,
  disabled,
  onSubmit,
}: {
  args: AskQuestionnaireArgs;
  disabled: boolean;
  onSubmit: (answers: QuestionnaireAnswers) => Promise<void>;
}) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (disabled) {
      return;
    }

    const form = event.currentTarget;
    const inputs = Array.from(form.querySelectorAll("input")).filter(
      (input) => input.form === form && !input.matches(":disabled"),
    );
    const answers = args.questions.map(({ id: questionId }) => {
      const fields = inputs.filter((input) => input.name === `question-${questionId}`);
      const choices = fields.filter((input) => input.checked).map((input) => input.value);
      const text = fields.find((input) => input.type === "text")?.value.trim();

      return { questionId, choices, ...(text ? { text } : {}) };
    });

    void onSubmit(answers).catch(() => undefined);
  };

  return (
    <Questionnaire shortcuts="letters" onSubmit={handleSubmit}>
      {args.questions.length > 1 && <QuestionnaireProgress />}
      {args.questions.map((question) => (
        <QuestionnaireItem
          key={question.id}
          name={`question-${question.id}`}
          multiple={question.kind === "multiple"}
          required={question.required ?? true}
        >
          <QuestionnaireTitle>{question.title}</QuestionnaireTitle>
          {question.description !== undefined && (
            <QuestionnaireDescription>{question.description}</QuestionnaireDescription>
          )}
          <QuestionBody question={question} />
          <QuestionnaireError />
        </QuestionnaireItem>
      ))}
      <QuestionnaireActions>
        <QuestionnairePrevious disabled={disabled} />
        <QuestionnaireSkip disabled={disabled} />
        <QuestionnaireNext disabled={disabled} />
        <QuestionnaireSubmit disabled={disabled}>Submit</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

export function QuestionnaireCard({
  sessionId,
  runId,
  tool,
  args,
  reply,
}: {
  sessionId: string;
  runId: RunId | undefined;
  tool: DisplayToolBlock;
  args: AskQuestionnaireArgs;
  reply: ChatCardState;
}) {
  const resultText = tool.result === undefined ? "" : formatToolPayload(tool.result);
  const legacy = resultText.startsWith("Showing the user a questionnaire with ");
  const legacyAnswer = legacy ? reply.nextUserMessage : undefined;
  const answers =
    legacyAnswer === undefined
      ? parseQuestionnaireResult(args, resultText)
      : parseQuestionnaireResponse(args, legacyAnswer);
  const answered = answers !== undefined || legacyAnswer !== undefined;
  const canRespond = runId !== undefined || legacy;
  const submit = useMutation({
    mutationFn: async (submission: { sessionId: string; reply: QuestionnaireReply }) =>
      expectOk(
        await appClient.sessions[":sessionId"].questionnaire.$post({
          param: { sessionId: submission.sessionId },
          json: submission.reply,
        }),
      ),
  });

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <ListChecksIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 text-sm font-semibold">{args.title ?? "Questionnaire"}</div>
        </div>
        <StatusBadge status={answered ? "success" : "attention"}>
          {answered ? "Answered" : canRespond ? "Needs input" : "Closed"}
        </StatusBadge>
      </div>
      {answers !== undefined && <AnsweredSummary args={args} answers={answers} />}
      {answered && answers === undefined && (
        <p className="text-xs text-muted-foreground">Responded in chat.</p>
      )}
      {!answered && canRespond && (
        <QuestionnaireForm
          args={args}
          disabled={submit.isPending || submit.isSuccess || (legacy && reply.disabled)}
          onSubmit={async (submittedAnswers) => {
            if (runId !== undefined) {
              await submit.mutateAsync({
                sessionId,
                reply: { runId, toolCallId: tool.toolCallId, answers: submittedAnswers },
              });

              return;
            }

            if (legacy) {
              await reply.onSubmit(formatQuestionnaireResponse(args, submittedAnswers));
            }
          }}
        />
      )}
      {submit.error !== null && (
        <p role="alert" className="text-xs text-destructive">
          {submit.error.message}
        </p>
      )}
    </div>
  );
}
