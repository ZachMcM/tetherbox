import { z } from "zod";

export const ASK_QUESTIONNAIRE_TOOL_NAME = "ask_questionnaire";
export const QUESTIONNAIRE_RESPONSE_PREFIX = "Questionnaire responses:";
export const QUESTIONNAIRE_SKIPPED_LABEL = "(skipped)";

export const questionnaireOptionSchema = z.object({
  value: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(400).optional(),
});
export type QuestionnaireOption = z.infer<typeof questionnaireOptionSchema>;

const questionnaireQuestionBaseSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(500).optional(),
  required: z.boolean().optional(),
});

export const questionnaireQuestionSchema = z.discriminatedUnion("kind", [
  questionnaireQuestionBaseSchema.extend({
    kind: z.literal("single"),
    options: z.array(questionnaireOptionSchema).min(1).max(20),
    allowOther: z.boolean().optional(),
    otherPlaceholder: z.string().trim().min(1).max(200).optional(),
  }),
  questionnaireQuestionBaseSchema.extend({
    kind: z.literal("multiple"),
    options: z.array(questionnaireOptionSchema).min(1).max(20),
    allowOther: z.boolean().optional(),
    otherPlaceholder: z.string().trim().min(1).max(200).optional(),
  }),
  questionnaireQuestionBaseSchema.extend({
    kind: z.literal("text"),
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

export function formatQuestionnaireResponse(
  args: AskQuestionnaireArgs,
  answersById: Readonly<Record<string, readonly string[]>>,
): string {
  const blocks = args.questions.map((question, index) => {
    const cleaned = (answersById[question.id] ?? [])
      .map(normalizeInline)
      .filter((value) => value !== "");
    const answerText = cleaned.length > 0 ? cleaned.join(", ") : QUESTIONNAIRE_SKIPPED_LABEL;

    return `${index + 1}. ${normalizeInline(question.title)}\nAnswer: ${answerText}`;
  });

  return `${QUESTIONNAIRE_RESPONSE_PREFIX}\n\n${blocks.join("\n\n")}`;
}

export function parseQuestionnaireResponse(text: string): ParsedQuestionnaireAnswer[] | undefined {
  const trimmed = text.trim();

  if (!trimmed.startsWith(`${QUESTIONNAIRE_RESPONSE_PREFIX}\n`)) {
    return undefined;
  }

  const body = trimmed.slice(QUESTIONNAIRE_RESPONSE_PREFIX.length).trim();

  if (body === "") {
    return undefined;
  }

  const entries: ParsedQuestionnaireAnswer[] = [];

  for (const block of body.split(/\n{2,}/)) {
    const match = /^\d+\.\s+(.+)\nAnswer:\s*([\s\S]*)$/.exec(block.trim());

    if (match?.[1] === undefined || match[2] === undefined) {
      return undefined;
    }

    entries.push({ title: match[1].trim(), answer: match[2].trim() });
  }

  return entries.length > 0 ? entries : undefined;
}
