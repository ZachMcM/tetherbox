import { z } from "zod";
import { runIdSchema } from "./ids.ts";

export const ASK_QUESTIONS_TOOL_NAME = "ask_questions";
const LEGACY_ASK_QUESTIONS_TOOL_NAME = "ask_questionnaire";
const QUESTIONNAIRE_RESPONSE_PREFIX = "My answers:";
const LEGACY_QUESTIONNAIRE_RESPONSE_PREFIX = "Questionnaire responses:";
const QUESTIONNAIRE_SKIPPED_LABEL = "(skipped)";

export function isAskQuestionsToolName(name: string): boolean {
  return name === ASK_QUESTIONS_TOOL_NAME || name === LEGACY_ASK_QUESTIONS_TOOL_NAME;
}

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

export const questionnaireRequestSchema = z.object({
  toolCallId: z.string().min(1),
  questionnaire: askQuestionsArgsSchema,
});
export type QuestionnaireRequest = z.infer<typeof questionnaireRequestSchema>;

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

export const questionnaireReplySchema = questionnaireResultSchema.extend({
  runId: runIdSchema,
  toolCallId: questionnaireRequestSchema.shape.toolCallId,
});
export type QuestionnaireReply = z.infer<typeof questionnaireReplySchema>;

export interface ParsedQuestionnaireAnswer {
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

export function questionnaireAnswersMatch(
  args: AskQuestionsArgs,
  answers: QuestionnaireAnswers,
): boolean {
  if (answers.length !== args.questions.length) {
    return false;
  }

  return args.questions.every((question) => {
    const answer = answers.find(({ questionId }) => questionId === question.id);

    if (answer === undefined) {
      return false;
    }

    const { choices, text } = answer;
    const count = choices.length + (text === undefined ? 0 : 1);

    if (
      (count === 0 && question.required !== false) ||
      (count > 1 && question.kind !== "multiple") ||
      (text !== undefined && question.kind !== "text" && !question.allowOther) ||
      new Set(choices).size !== choices.length
    ) {
      return false;
    }

    const options = question.kind === "text" ? [] : question.options;

    return choices.every((choice) => options.some(({ value }) => value === choice));
  });
}

export function parseQuestionnaireResponse(
  args: AskQuestionsArgs,
  text: string,
): ParsedQuestionnaireAnswer[] | undefined {
  const prefix = [QUESTIONNAIRE_RESPONSE_PREFIX, LEGACY_QUESTIONNAIRE_RESPONSE_PREFIX]
    .map((label) => `${label}\n\n`)
    .find((candidate) => text.startsWith(candidate));

  if (prefix === undefined) {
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

    answers.push({ title: question.title, answer: block.slice(header.length) });
  }

  return answers;
}
