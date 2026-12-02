import { z } from "zod";

export const ASK_QUESTIONS_TOOL_NAME = "ask_questions";
const QUESTIONNAIRE_RESPONSE_PREFIX = "My answers:";
const QUESTIONNAIRE_SKIPPED_LABEL = "(skipped)";

const questionFields = {
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(500).optional(),
  required: z.boolean().optional(),
};
const choiceFields = {
  ...questionFields,
  options: z
    .array(
      z.object({
        value: z.string().trim().min(1).max(120),
        label: z.string().trim().min(1).max(200),
        description: z.string().trim().min(1).max(400).optional(),
      }),
    )
    .min(1)
    .max(20),
  otherPlaceholder: z.string().trim().min(1).max(200).optional(),
};

const questionnaireQuestionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("single"), ...choiceFields }),
  z.object({ kind: z.literal("multiple"), ...choiceFields }),
  z.object({
    kind: z.literal("text"),
    ...questionFields,
    placeholder: z.string().trim().min(1).max(200).optional(),
  }),
]);
export type QuestionnaireQuestion = z.infer<typeof questionnaireQuestionSchema>;

export const askQuestionsArgsSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    questions: z.array(questionnaireQuestionSchema).min(1).max(12),
  })
  .superRefine((value, ctx) => {
    const seenQuestionIds = new Set<string>();

    value.questions.forEach((question, qIndex) => {
      if (seenQuestionIds.has(question.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["questions", qIndex, "id"],
          message: `duplicate question id "${question.id}"`,
        });
      }

      seenQuestionIds.add(question.id);

      if (question.kind === "single" || question.kind === "multiple") {
        const seenValues = new Set<string>();

        question.options.forEach((option, oIndex) => {
          if (seenValues.has(option.value)) {
            ctx.addIssue({
              code: "custom",
              path: ["questions", qIndex, "options", oIndex, "value"],
              message: `duplicate option value "${option.value}" in question "${question.id}"`,
            });
          }

          seenValues.add(option.value);
        });
      }
    });
  });
export type AskQuestionsArgs = z.infer<typeof askQuestionsArgsSchema>;

export const questionnaireResultSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1).max(64),
        choices: z.array(z.string().min(1).max(120)).max(20),
        text: z.string().trim().min(1).optional(),
      }),
    )
    .max(12),
});
export type QuestionnaireAnswers = z.infer<typeof questionnaireResultSchema>["answers"];

export interface ParsedQuestionnaireAnswer {
  questionId: string;
  title: string;
  answer: string;
}

function normalizeInline(value: string): string {
  return value.trim().replace(/\s*\n+\s*/g, " ");
}

function questionHeader(title: string, index: number): string {
  return `${index + 1}. ${normalizeInline(title)}\nAnswer: `;
}

export function summarizeQuestionnaireAnswers(
  args: AskQuestionsArgs,
  answers: QuestionnaireAnswers,
): ParsedQuestionnaireAnswer[] {
  return args.questions.map((question) => {
    const answer = answers.find(({ questionId }) => questionId === question.id);
    const options = question.kind === "text" ? [] : question.options;
    const labels = (answer?.choices ?? []).map(
      (choice) => options.find(({ value }) => value === choice)?.label ?? choice,
    );

    if (answer?.text !== undefined) {
      labels.push(answer.text);
    }

    return {
      questionId: question.id,
      title: question.title,
      answer:
        labels.length > 0 ? labels.map(normalizeInline).join(", ") : QUESTIONNAIRE_SKIPPED_LABEL,
    };
  });
}

export function formatQuestionnaireResponse(
  args: AskQuestionsArgs,
  answers: QuestionnaireAnswers,
): string {
  const blocks = summarizeQuestionnaireAnswers(args, answers).map(
    ({ title, answer }, index) => `${questionHeader(title, index)}${answer}`,
  );

  return `${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n${blocks.join("\n\n")}`;
}

export function isQuestionnaireResponse(text: string): boolean {
  return text.startsWith(`${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n`);
}

export function parseQuestionnaireResponse(
  args: AskQuestionsArgs,
  text: string,
): ParsedQuestionnaireAnswer[] | undefined {
  const prefix = `${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n`;

  if (!isQuestionnaireResponse(text)) {
    return undefined;
  }

  const blocks = text.slice(prefix.length).split("\n\n");

  if (blocks.length !== args.questions.length) {
    return undefined;
  }

  const answers: ParsedQuestionnaireAnswer[] = [];

  for (const [index, question] of args.questions.entries()) {
    const header = questionHeader(question.title, index);
    const block = blocks[index];

    if (block === undefined || !block.startsWith(header)) {
      return undefined;
    }

    answers.push({
      questionId: question.id,
      title: question.title,
      answer: block.slice(header.length),
    });
  }

  return answers;
}
