import { z } from "zod";
import { botIdSchema, entryNameSchema, runIdSchema, sessionIdSchema } from "./ids.ts";

export const mcpElicitationTitledOptionSchema = z.object({
  const: z.string(),
  title: z.string(),
});
export type McpElicitationTitledOption = z.infer<typeof mcpElicitationTitledOptionSchema>;

export const mcpElicitationStringFormatSchema = z.enum(["email", "uri", "date", "date-time"]);
export type McpElicitationStringFormat = z.infer<typeof mcpElicitationStringFormatSchema>;

const basePropertyFields = {
  title: z.string().optional(),
  description: z.string().optional(),
};

export const mcpElicitationStringPropertySchema = z.object({
  ...basePropertyFields,
  type: z.literal("string"),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().nonnegative().optional(),
  format: mcpElicitationStringFormatSchema.optional(),
  enum: z.array(z.string()).min(1).optional(),
  enumNames: z.array(z.string()).optional(),
  oneOf: z.array(mcpElicitationTitledOptionSchema).min(1).optional(),
  default: z.string().optional(),
});

export const mcpElicitationNumberPropertySchema = z.object({
  ...basePropertyFields,
  type: z.enum(["number", "integer"]),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  default: z.number().optional(),
});

export const mcpElicitationBooleanPropertySchema = z.object({
  ...basePropertyFields,
  type: z.literal("boolean"),
  default: z.boolean().optional(),
});

export const mcpElicitationArrayPropertySchema = z.object({
  ...basePropertyFields,
  type: z.literal("array"),
  minItems: z.number().int().nonnegative().optional(),
  maxItems: z.number().int().nonnegative().optional(),
  items: z.union([
    z.object({
      type: z.literal("string"),
      enum: z.array(z.string()).min(1),
    }),
    z.object({
      anyOf: z.array(mcpElicitationTitledOptionSchema).min(1),
    }),
  ]),
  default: z.array(z.string()).optional(),
});

export const mcpElicitationPropertySchema = z.discriminatedUnion("type", [
  mcpElicitationStringPropertySchema,
  mcpElicitationNumberPropertySchema,
  mcpElicitationBooleanPropertySchema,
  mcpElicitationArrayPropertySchema,
]);
export type McpElicitationPropertySchema = z.infer<typeof mcpElicitationPropertySchema>;

export const mcpElicitationRequestedSchema = z.object({
  type: z.literal("object"),
  properties: z.record(z.string(), mcpElicitationPropertySchema),
  required: z.array(z.string()).optional(),
});
export type McpElicitationRequestedSchema = z.infer<typeof mcpElicitationRequestedSchema>;

export const mcpFormElicitationParamsSchema = z.object({
  mode: z.literal("form").optional(),
  message: z.string().min(1),
  requestedSchema: mcpElicitationRequestedSchema,
});
export type McpFormElicitationParams = z.infer<typeof mcpFormElicitationParamsSchema>;

export const mcpElicitationValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.string()),
]);
export type McpElicitationValue = z.infer<typeof mcpElicitationValueSchema>;

export const mcpElicitationContentSchema = z.record(z.string(), mcpElicitationValueSchema);
export type McpElicitationContent = z.infer<typeof mcpElicitationContentSchema>;

export const mcpElicitationResponseSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("accept"),
    content: mcpElicitationContentSchema,
  }),
  z.object({ action: z.literal("decline") }),
  z.object({ action: z.literal("cancel") }),
]);
export type McpElicitationResponse = z.infer<typeof mcpElicitationResponseSchema>;

export const mcpElicitationCreateInputSchema = z.object({
  serverName: entryNameSchema,
  message: z.string().min(1),
  requestedSchema: mcpElicitationRequestedSchema,
});
export type McpElicitationCreateInput = z.infer<typeof mcpElicitationCreateInputSchema>;

export const pendingMcpElicitationSchema = z.object({
  id: z.string().min(1),
  botId: botIdSchema,
  sessionId: sessionIdSchema,
  runId: runIdSchema,
  serverName: entryNameSchema,
  message: z.string().min(1),
  requestedSchema: mcpElicitationRequestedSchema,
  createdAt: z.iso.datetime(),
});
export type PendingMcpElicitation = z.infer<typeof pendingMcpElicitationSchema>;

export interface McpElicitationSelectOption {
  value: string;
  label: string;
}

interface McpElicitationFieldBase {
  name: string;
  label: string;
  description?: string;
  required: boolean;
}

export type McpElicitationField =
  | (McpElicitationFieldBase & {
      kind: "single_select";
      options: McpElicitationSelectOption[];
      defaultValue?: string;
    })
  | (McpElicitationFieldBase & {
      kind: "multi_select";
      options: McpElicitationSelectOption[];
      minItems?: number;
      maxItems?: number;
      defaultValue?: string[];
    })
  | (McpElicitationFieldBase & {
      kind: "boolean";
      defaultValue?: boolean;
    })
  | (McpElicitationFieldBase & {
      kind: "number";
      integer: boolean;
      minimum?: number;
      maximum?: number;
      defaultValue?: number;
    })
  | (McpElicitationFieldBase & {
      kind: "string";
      format?: McpElicitationStringFormat;
      minLength?: number;
      maxLength?: number;
      defaultValue?: string;
    });

function fieldLabel(name: string, title: string | undefined): string {
  if (title !== undefined && title.trim() !== "") {
    return title.trim();
  }

  return name.replaceAll(/[_-]+/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function parseMcpElicitationFields(
  schema: McpElicitationRequestedSchema,
): McpElicitationField[] {
  const requiredSet = new Set(schema.required ?? []);

  return Object.entries(schema.properties).map(([name, property]): McpElicitationField => {
    const base: McpElicitationFieldBase = {
      name,
      label: fieldLabel(name, property.title),
      ...(property.description !== undefined ? { description: property.description } : {}),
      required: requiredSet.has(name),
    };

    switch (property.type) {
      case "string": {
        if (property.oneOf !== undefined) {
          return {
            ...base,
            kind: "single_select",
            options: property.oneOf.map((option) => ({
              value: option.const,
              label: option.title,
            })),
            ...(property.default !== undefined ? { defaultValue: property.default } : {}),
          };
        }

        if (property.enum !== undefined) {
          return {
            ...base,
            kind: "single_select",
            options: property.enum.map((value, index) => ({
              value,
              label: property.enumNames?.[index] ?? value,
            })),
            ...(property.default !== undefined ? { defaultValue: property.default } : {}),
          };
        }

        return {
          ...base,
          kind: "string",
          ...(property.format !== undefined ? { format: property.format } : {}),
          ...(property.minLength !== undefined ? { minLength: property.minLength } : {}),
          ...(property.maxLength !== undefined ? { maxLength: property.maxLength } : {}),
          ...(property.default !== undefined ? { defaultValue: property.default } : {}),
        };
      }
      case "array": {
        const options =
          "anyOf" in property.items
            ? property.items.anyOf.map((option) => ({ value: option.const, label: option.title }))
            : property.items.enum.map((value) => ({ value, label: value }));

        return {
          ...base,
          kind: "multi_select",
          options,
          ...(property.minItems !== undefined ? { minItems: property.minItems } : {}),
          ...(property.maxItems !== undefined ? { maxItems: property.maxItems } : {}),
          ...(property.default !== undefined ? { defaultValue: property.default } : {}),
        };
      }
      case "boolean":
        return {
          ...base,
          kind: "boolean",
          ...(property.default !== undefined ? { defaultValue: property.default } : {}),
        };
      case "number":
      case "integer":
        return {
          ...base,
          kind: "number",
          integer: property.type === "integer",
          ...(property.minimum !== undefined ? { minimum: property.minimum } : {}),
          ...(property.maximum !== undefined ? { maximum: property.maximum } : {}),
          ...(property.default !== undefined ? { defaultValue: property.default } : {}),
        };
      default: {
        const exhaustive: never = property;

        return exhaustive;
      }
    }
  });
}

export function validateMcpElicitationContent(
  schema: McpElicitationRequestedSchema,
  content: McpElicitationContent,
): string | null {
  const fields = parseMcpElicitationFields(schema);
  const allowedKeys = new Set(fields.map((field) => field.name));

  for (const key of Object.keys(content)) {
    if (!allowedKeys.has(key)) {
      return `Unexpected field "${key}".`;
    }
  }

  for (const field of fields) {
    const value = content[field.name];

    if (value === undefined) {
      if (field.required) {
        return `"${field.label}" is required.`;
      }

      continue;
    }

    switch (field.kind) {
      case "single_select":
        if (typeof value !== "string" || !field.options.some((option) => option.value === value)) {
          return `"${field.label}" must be one of the available options.`;
        }

        break;
      case "multi_select":
        if (
          !Array.isArray(value) ||
          !value.every((entry) => field.options.some((option) => option.value === entry))
        ) {
          return `"${field.label}" contains an invalid selection.`;
        }

        if (field.minItems !== undefined && value.length < field.minItems) {
          return `"${field.label}" requires at least ${field.minItems} selection(s).`;
        }

        if (field.maxItems !== undefined && value.length > field.maxItems) {
          return `"${field.label}" allows at most ${field.maxItems} selection(s).`;
        }

        break;
      case "boolean":
        if (typeof value !== "boolean") {
          return `"${field.label}" must be a boolean.`;
        }

        break;
      case "number":
        if (typeof value !== "number" || !Number.isFinite(value)) {
          return `"${field.label}" must be a number.`;
        }

        if (field.integer && !Number.isInteger(value)) {
          return `"${field.label}" must be a whole number.`;
        }

        if (field.minimum !== undefined && value < field.minimum) {
          return `"${field.label}" must be at least ${field.minimum}.`;
        }

        if (field.maximum !== undefined && value > field.maximum) {
          return `"${field.label}" must be at most ${field.maximum}.`;
        }

        break;
      case "string":
        if (typeof value !== "string") {
          return `"${field.label}" must be text.`;
        }

        if (field.minLength !== undefined && value.length < field.minLength) {
          return `"${field.label}" must be at least ${field.minLength} character(s).`;
        }

        if (field.maxLength !== undefined && value.length > field.maxLength) {
          return `"${field.label}" must be at most ${field.maxLength} character(s).`;
        }

        if (field.format !== undefined) {
          switch (field.format) {
            case "email":
              if (!z.email().safeParse(value).success) {
                return `"${field.label}" must be a valid email address.`;
              }

              break;
            case "uri":
              if (!URL.canParse(value)) {
                return `"${field.label}" must be a valid URI.`;
              }

              break;
            case "date":
              if (!z.iso.date().safeParse(value).success) {
                return `"${field.label}" must be a valid date (YYYY-MM-DD).`;
              }

              break;
            case "date-time":
              if (!z.iso.datetime({ offset: true }).safeParse(value).success) {
                return `"${field.label}" must be a valid RFC 3339 date-time.`;
              }

              break;
            default: {
              const exhaustive: never = field.format;

              return exhaustive;
            }
          }
        }

        break;
      default: {
        const exhaustive: never = field;

        return exhaustive;
      }
    }
  }

  return null;
}
