import { useState, type FormEvent } from "react";
import {
  askQuestionnaireArgsSchema,
  formatQuestionnaireResponse,
  type AskQuestionnaireArgs,
  type ParsedQuestionnaireAnswer,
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

export type QuestionnaireSubmitHandler = (message: string) => Promise<void> | void;

export function parseAskQuestionnaireArgs(args: unknown): AskQuestionnaireArgs | undefined {
  const parsed = askQuestionnaireArgsSchema.safeParse(args);

  return parsed.success ? parsed.data : undefined;
}

function mapRawAnswers(question: QuestionnaireQuestion, values: readonly string[]): string[] {
  const cleaned = values.map((value) => value.trim()).filter((value) => value !== "");

  if (question.kind === "text") {
    return cleaned;
  }

  const labelByValue = new Map(question.options.map((option) => [option.value, option.label]));

  return cleaned.map((value) => labelByValue.get(value) ?? value);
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

export function QuestionnaireCard({
  args,
  answered,
  parsedAnswers,
  disabled = false,
  onSubmit,
}: {
  args: AskQuestionnaireArgs;
  answered: boolean;
  parsedAnswers?: readonly ParsedQuestionnaireAnswer[] | undefined;
  disabled?: boolean;
  onSubmit: QuestionnaireSubmitHandler;
}) {
  const [submitting, setSubmitting] = useState(false);

  if (answered) {
    return (
      <div className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 gap-2.5">
            <ListChecksIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 text-sm font-semibold">{args.title ?? "Questionnaire"}</div>
          </div>
          <StatusBadge status="success">Answered</StatusBadge>
        </div>
        {parsedAnswers !== undefined && parsedAnswers.length > 0 ? (
          <dl className="space-y-2 text-xs">
            {parsedAnswers.map((entry, index) => (
              <div key={`${entry.title}-${index}`} className="space-y-0.5">
                <dt className="font-medium text-muted-foreground">{entry.title}</dt>
                <dd className="text-foreground">{entry.answer}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-xs text-muted-foreground">Responded in chat.</p>
        )}
      </div>
    );
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (submitting || disabled) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const answersById: Record<string, string[]> = {};

    for (const question of args.questions) {
      const rawValues = formData
        .getAll(question.id)
        .filter((value): value is string => typeof value === "string");

      answersById[question.id] = mapRawAnswers(question, rawValues);
    }

    const formatted = formatQuestionnaireResponse(args, answersById);

    setSubmitting(true);

    try {
      await onSubmit(formatted);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <ListChecksIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 text-sm font-semibold">{args.title ?? "Questionnaire"}</div>
        </div>
        <StatusBadge status="attention">Needs input</StatusBadge>
      </div>
      <Questionnaire shortcuts="letters" onSubmit={(event) => void handleSubmit(event)}>
        {args.questions.length > 1 && <QuestionnaireProgress />}
        {args.questions.map((question) => (
          <QuestionnaireItem
            key={question.id}
            name={question.id}
            multiple={question.kind === "multiple"}
            required={question.required ?? true}
            disabled={submitting || disabled}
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
          <QuestionnairePrevious disabled={submitting || disabled} />
          <QuestionnaireSkip disabled={submitting || disabled} />
          <QuestionnaireNext disabled={submitting || disabled} />
          <QuestionnaireSubmit disabled={submitting || disabled}>
            {submitting ? "Sending…" : "Submit"}
          </QuestionnaireSubmit>
        </QuestionnaireActions>
      </Questionnaire>
    </div>
  );
}
