import { z } from "zod";

export const ASK_QUESTIONNAIRE_TOOL_NAME = "ask_questionnaire";
const QUESTIONNAIRE_RESPONSE_PREFIX = "Questionnaire responses:";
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
  allowOther: z.boolean().optional(),
  otherPlaceholder: z.string().trim().min(1).max(200).optional(),
};

export const questionnaireQuestionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("single"), ...choiceFields }),
  z.object({ kind: z.literal("multiple"), ...choiceFields }),
  z.object({
    kind: z.literal("text"),
    ...questionFields,
    placeholder: z.string().trim().min(1).max(200).optional(),
  }),
]);
export type QuestionnaireQuestion = z.infer<typeof questionnaireQuestionSchema>;

export const askQuestionnaireArgsSchema = z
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
export type AskQuestionnaireArgs = z.infer<typeof askQuestionnaireArgsSchema>;

export interface ParsedQuestionnaireAnswer {
  title: string;
  answer: string;
}

function normalizeInline(value: string): string {
  return value.trim().replace(/\s*\n+\s*/g, " ");
}

function questionHeader(question: QuestionnaireQuestion, index: number): string {
  return `${index + 1}. ${normalizeInline(question.title)}\nAnswer: `;
}

export function formatQuestionnaireResponse(
  args: AskQuestionnaireArgs,
  answersById: Readonly<Record<string, readonly string[]>>,
): string {
  const blocks = args.questions.map((question, index) => {
    const cleaned = (answersById[question.id] ?? [])
      .map(normalizeInline)
      .filter((value) => value !== "");
    const answerText = cleaned.length > 0 ? cleaned.join(", ") : QUESTIONNAIRE_SKIPPED_LABEL;

    return `${questionHeader(question, index)}${answerText}`;
  });

  return `${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n${blocks.join("\n\n")}`;
}

export function parseQuestionnaireResponse(
  args: AskQuestionnaireArgs,
  text: string,
): ParsedQuestionnaireAnswer[] | undefined {
  const prefix = `${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n`;

  if (!text.startsWith(prefix)) {
    return undefined;
  }

  const blocks = text.slice(prefix.length).split("\n\n");

  if (blocks.length !== args.questions.length) {
    return undefined;
  }

  const answers: ParsedQuestionnaireAnswer[] = [];

  for (const [index, question] of args.questions.entries()) {
    const header = questionHeader(question, index);
    const block = blocks[index];

    if (block === undefined || !block.startsWith(header)) {
      return undefined;
    }

    answers.push({ title: question.title, answer: block.slice(header.length) });
  }

  return answers;
}
