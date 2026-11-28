import type { FormEvent } from "react";
import {
  askQuestionnaireArgsSchema,
  formatQuestionnaireResponse,
  parseQuestionnaireResponse,
  type AskQuestionnaireArgs,
  type QuestionnaireQuestion,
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

export type QuestionnaireSubmitHandler = (message: string) => Promise<void>;

export function parseAskQuestionnaireArgs(args: unknown): AskQuestionnaireArgs | undefined {
  const parsed = askQuestionnaireArgsSchema.safeParse(args);

  return parsed.success ? parsed.data : undefined;
}

function answerLabels(question: QuestionnaireQuestion, values: readonly string[]): string[] {
  if (question.kind === "text") {
    return [...values];
  }

  const labelByValue = new Map(question.options.map((option) => [option.value, option.label]));

  return values.map((value) => labelByValue.get(value) ?? value);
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

function AnsweredSummary({ args, answerText }: { args: AskQuestionnaireArgs; answerText: string }) {
  const answers = parseQuestionnaireResponse(args, answerText);

  if (answers === undefined) {
    return <p className="text-xs text-muted-foreground">Responded in chat.</p>;
  }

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
  onSubmit: QuestionnaireSubmitHandler;
}) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (disabled) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const answersById = Object.fromEntries(
      args.questions.map((question) => [
        question.id,
        answerLabels(
          question,
          formData.getAll(question.id).filter((value) => typeof value === "string"),
        ),
      ]),
    );

    void onSubmit(formatQuestionnaireResponse(args, answersById)).catch(() => undefined);
  };

  return (
    <Questionnaire shortcuts="letters" onSubmit={handleSubmit}>
      {args.questions.length > 1 && <QuestionnaireProgress />}
      {args.questions.map((question) => (
        <QuestionnaireItem
          key={question.id}
          name={question.id}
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
  args,
  answerText,
  disabled,
  onSubmit,
}: {
  args: AskQuestionnaireArgs;
  answerText: string | undefined;
  disabled: boolean;
  onSubmit: QuestionnaireSubmitHandler;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <ListChecksIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 text-sm font-semibold">{args.title ?? "Questionnaire"}</div>
        </div>
        {answerText === undefined ? (
          <StatusBadge status="attention">Needs input</StatusBadge>
        ) : (
          <StatusBadge status="success">Answered</StatusBadge>
        )}
      </div>
      {answerText === undefined ? (
        <QuestionnaireForm args={args} disabled={disabled} onSubmit={onSubmit} />
      ) : (
        <AnsweredSummary args={args} answerText={answerText} />
      )}
    </div>
  );
}
