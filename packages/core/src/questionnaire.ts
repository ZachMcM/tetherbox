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

function normalizeInline(value: string): string {
  return value.trim().replace(/\s*\n+\s*/g, " ");
}

export function formatQuestionnaireResponse(
  args: AskQuestionsArgs,
  answers: QuestionnaireAnswers,
): string {
  const blocks = args.questions.map((question, index) => {
    const answer = answers.find(({ questionId }) => questionId === question.id);
    const options = question.kind === "text" ? [] : question.options;
    const labels = (answer?.choices ?? []).map(
      (choice) => options.find(({ value }) => value === choice)?.label ?? choice,
    );

    if (answer?.text !== undefined) {
      labels.push(answer.text);
    }

    const summary =
      labels.length > 0 ? labels.map(normalizeInline).join(", ") : QUESTIONNAIRE_SKIPPED_LABEL;

    return `${index + 1}. ${normalizeInline(question.title)}\nAnswer: ${summary}`;
  });

  return `${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n${blocks.join("\n\n")}`;
}

export function isQuestionnaireResponse(text: string): boolean {
  return text.startsWith(`${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n`);
}
