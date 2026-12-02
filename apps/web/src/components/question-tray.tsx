import { useCallback, useEffect, useState } from "react";
import {
  ASK_QUESTIONS_TOOL_NAME,
  askQuestionsArgsSchema,
  formatQuestionnaireResponse,
  questionnaireResultSchema,
  summarizeQuestionnaireAnswers,
  type AskQuestionsArgs,
  type ParsedQuestionnaireAnswer,
  type QuestionnaireAnswers,
  type QuestionnaireQuestion,
} from "@tetherbox/core/app";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@tetherbox/ui/components/button";
import { Kbd } from "@tetherbox/ui/components/kbd";
import { cn } from "@tetherbox/ui/lib/utils";
import { formatToolPayload, type DisplayItem } from "../lib/transcript.ts";

export interface PendingQuestionnaire {
  toolCallId: string;
  args: AskQuestionsArgs;
}

export function parseLegacyQuestionnaireResult(
  args: AskQuestionsArgs,
  result: unknown,
): ParsedQuestionnaireAnswer[] | undefined {
  if (result === undefined) {
    return undefined;
  }

  try {
    const parsed = questionnaireResultSchema.safeParse(JSON.parse(formatToolPayload(result)));

    return parsed.success ? summarizeQuestionnaireAnswers(args, parsed.data.answers) : undefined;
  } catch {
    return undefined;
  }
}

export function findPendingQuestionnaire(
  items: readonly DisplayItem[],
  running: boolean,
): PendingQuestionnaire | undefined {
  if (running) {
    return undefined;
  }

  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];

    if (item === undefined || item.kind === "user") {
      return undefined;
    }

    for (let j = item.blocks.length - 1; j >= 0; j -= 1) {
      const block = item.blocks[j];

      if (
        block?.kind === "tool" &&
        block.toolName === ASK_QUESTIONS_TOOL_NAME &&
        block.status === "done"
      ) {
        const parsed = askQuestionsArgsSchema.safeParse(block.args);

        if (
          parsed.success &&
          parseLegacyQuestionnaireResult(parsed.data, block.result) === undefined
        ) {
          return { toolCallId: block.toolCallId, args: parsed.data };
        }
      }
    }
  }

  return undefined;
}

function questionPlaceholder(question: QuestionnaireQuestion): string {
  if (question.kind === "text") {
    return question.placeholder ?? "Type your answer…";
  }

  return (
    question.otherPlaceholder ??
    "Type your own answer, or leave this blank to use the selected option"
  );
}

function isQuestionAnswered(
  question: QuestionnaireQuestion,
  choices: readonly string[],
  text: string,
): boolean {
  if (question.required === false) {
    return true;
  }

  return choices.length > 0 || text.trim() !== "";
}

export function useQuestionDraft({
  activeQuestion,
  value,
  onValueChange,
}: {
  activeQuestion: PendingQuestionnaire | null;
  value: string;
  onValueChange: (value: string) => void;
}) {
  const activeToolCallId = activeQuestion?.toolCallId ?? null;
  const [stepIndex, setStepIndex] = useState(0);
  const [choicesById, setChoicesById] = useState<Record<string, string[]>>({});
  const [textById, setTextById] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const reset = useCallback(() => {
    setStepIndex(0);
    setChoicesById({});
    setTextById({});
    setError(null);
  }, []);

  useEffect(() => {
    reset();
  }, [activeToolCallId, reset]);

  const currentQuestion = activeQuestion?.args.questions[stepIndex];
  const currentChoices =
    currentQuestion !== undefined ? (choicesById[currentQuestion.id] ?? []) : [];
  const totalQuestions = activeQuestion?.args.questions.length ?? 0;
  const isLastQuestion = totalQuestions > 0 && stepIndex === totalQuestions - 1;

  const goToStep = useCallback(
    (nextIndex: number) => {
      if (activeQuestion === null || currentQuestion === undefined) {
        return;
      }

      const nextQuestion = activeQuestion.args.questions[nextIndex];

      if (nextQuestion === undefined) {
        return;
      }

      setTextById((previous) => ({ ...previous, [currentQuestion.id]: value }));
      setStepIndex(nextIndex);
      setError(null);
      onValueChange(textById[nextQuestion.id] ?? "");
    },
    [activeQuestion, currentQuestion, onValueChange, textById, value],
  );

  const toggleChoice = useCallback(
    (optionValue: string) => {
      if (currentQuestion === undefined || currentQuestion.kind === "text") {
        return;
      }

      setError(null);
      setChoicesById((previous) => {
        const existing = previous[currentQuestion.id] ?? [];

        if (currentQuestion.kind === "single") {
          return {
            ...previous,
            [currentQuestion.id]: existing.includes(optionValue) ? [] : [optionValue],
          };
        }

        return {
          ...previous,
          [currentQuestion.id]: existing.includes(optionValue)
            ? existing.filter((item) => item !== optionValue)
            : [...existing, optionValue],
        };
      });
    },
    [currentQuestion],
  );

  const advanceOrFormat = useCallback((): string | undefined => {
    if (activeQuestion === null || currentQuestion === undefined) {
      return undefined;
    }

    if (!isQuestionAnswered(currentQuestion, currentChoices, value)) {
      setError("Select an option or type an answer.");

      return undefined;
    }

    if (!isLastQuestion) {
      goToStep(stepIndex + 1);

      return undefined;
    }

    const nextTextById = { ...textById, [currentQuestion.id]: value };
    const missingIndex = activeQuestion.args.questions.findIndex((question) => {
      const choices = choicesById[question.id] ?? [];
      const text = nextTextById[question.id] ?? "";

      return !isQuestionAnswered(question, choices, text);
    });

    if (missingIndex !== -1) {
      goToStep(missingIndex);
      setError("Select an option or type an answer.");

      return undefined;
    }

    const answers: QuestionnaireAnswers = activeQuestion.args.questions.map((question) => {
      const choices = choicesById[question.id] ?? [];
      const trimmed = (nextTextById[question.id] ?? "").trim();

      return {
        questionId: question.id,
        choices,
        ...(trimmed !== "" ? { text: trimmed } : {}),
      };
    });

    setError(null);

    return formatQuestionnaireResponse(activeQuestion.args, answers);
  }, [
    activeQuestion,
    choicesById,
    currentChoices,
    currentQuestion,
    goToStep,
    isLastQuestion,
    stepIndex,
    textById,
    value,
  ]);

  return {
    stepIndex,
    currentChoices,
    isLastQuestion,
    error,
    clearError: () => setError(null),
    placeholder: currentQuestion !== undefined ? questionPlaceholder(currentQuestion) : undefined,
    canAdvance:
      currentQuestion !== undefined && isQuestionAnswered(currentQuestion, currentChoices, value),
    goToStep,
    toggleChoice,
    advanceOrFormat,
    reset,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tag = target.tagName;

  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function ChoiceIndicator({ kind, selected }: { kind: "single" | "multiple"; selected: boolean }) {
  if (kind === "single") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
          selected ? "border-primary bg-primary" : "border-muted-foreground/50",
        )}
      >
        {selected && <span className="size-1.5 rounded-full bg-primary-foreground" />}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-muted-foreground/50",
      )}
    >
      {selected && <CheckIcon className="size-3 stroke-[2.5]" />}
    </span>
  );
}

function QuestionChoicesList({
  question,
  selectedChoices,
  disabled,
  onToggleChoice,
}: {
  question: Extract<QuestionnaireQuestion, { kind: "single" | "multiple" }>;
  selectedChoices: readonly string[];
  disabled: boolean;
  onToggleChoice: (value: string) => void;
}) {
  return (
    <div
      role={question.kind === "single" ? "radiogroup" : "group"}
      aria-label={question.title}
      className="space-y-1"
    >
      {question.options.map((option, index) => {
        const selected = selectedChoices.includes(option.value);

        return (
          <button
            key={option.value}
            type="button"
            role={question.kind === "single" ? "radio" : "checkbox"}
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onToggleChoice(option.value)}
            className={cn(
              "flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
              selected ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-accent/50",
              disabled && "pointer-events-none opacity-50",
            )}
          >
            <span className="flex min-w-0 flex-1 items-start gap-2.5">
              <span className="mt-0.5">
                <ChoiceIndicator kind={question.kind} selected={selected} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block leading-snug">{option.label}</span>
                {option.description !== undefined && (
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                    {option.description}
                  </span>
                )}
              </span>
            </span>
            {index < 9 && <Kbd className="shrink-0">{index + 1}</Kbd>}
          </button>
        );
      })}
    </div>
  );
}

export function QuestionTray({
  args,
  stepIndex,
  onStepChange,
  selectedChoices,
  onToggleChoice,
  disabled,
  onDismiss,
}: {
  args: AskQuestionsArgs;
  stepIndex: number;
  onStepChange: (index: number) => void;
  selectedChoices: readonly string[];
  onToggleChoice: (value: string) => void;
  disabled: boolean;
  onDismiss: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const total = args.questions.length;
  const question = args.questions[stepIndex];

  useEffect(() => {
    if (
      disabled ||
      collapsed ||
      question === undefined ||
      (question.kind !== "single" && question.kind !== "multiple")
    ) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isEditableTarget(event.target)) {
        return;
      }

      if (event.key >= "1" && event.key <= "9") {
        const option = question.options[Number(event.key) - 1];

        if (option !== undefined) {
          event.preventDefault();
          onToggleChoice(option.value);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [collapsed, disabled, onToggleChoice, question]);

  if (question === undefined) {
    return null;
  }

  return (
    <div className="mx-3 rounded-t-2xl border border-b-0 border-border/80 bg-card text-card-foreground shadow-sm">
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <span className="truncate text-xs font-medium text-muted-foreground">
          {args.title ?? "Question"}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {total > 1 && (
            <div className="mr-1 flex items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={disabled || stepIndex === 0}
                aria-label="Previous question"
                onClick={() => onStepChange(stepIndex - 1)}
              >
                <ChevronLeftIcon className="size-3.5" />
              </Button>
              <span className="px-0.5 text-xs tabular-nums text-muted-foreground">
                {stepIndex + 1}/{total}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={disabled || stepIndex >= total - 1}
                aria-label="Next question"
                onClick={() => onStepChange(stepIndex + 1)}
              >
                <ChevronRightIcon className="size-3.5" />
              </Button>
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={collapsed ? "Expand questions" : "Collapse questions"}
            onClick={() => setCollapsed((current) => !current)}
          >
            {collapsed ? (
              <ChevronUpIcon className="size-3.5" />
            ) : (
              <ChevronDownIcon className="size-3.5" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss questions"
            onClick={onDismiss}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {!collapsed && (
        <div className="space-y-2.5 px-4 pb-3.5">
          <div className="space-y-0.5">
            <div className="flex items-baseline gap-2">
              <p className="text-sm font-medium text-foreground">{question.title}</p>
              {question.required === false && (
                <span className="text-xs text-muted-foreground">Optional</span>
              )}
            </div>
            {question.description !== undefined && (
              <p className="text-xs text-muted-foreground">{question.description}</p>
            )}
          </div>

          {(question.kind === "single" || question.kind === "multiple") && (
            <QuestionChoicesList
              question={question}
              selectedChoices={selectedChoices}
              disabled={disabled}
              onToggleChoice={onToggleChoice}
            />
          )}
        </div>
      )}
    </div>
  );
}
