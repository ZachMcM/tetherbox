import {
  parseMcpElicitationFields,
  validateMcpElicitationContent,
  type McpElicitationContent,
  type McpElicitationField,
  type McpElicitationResponse,
  type McpElicitationSelectOption,
  type McpElicitationValue,
  type PendingMcpElicitation,
} from "@tetherbox/core";

const YES = new Set(["yes", "y", "approve", "allow", "ok", "okay", "accept", "true"]);
const NO = new Set(["no", "n", "deny", "decline", "reject", "false"]);
const CANCEL = "cancel";
const SKIP = "skip";

type FieldAnswer =
  | { kind: "value"; value: McpElicitationValue | undefined }
  | { kind: "invalid"; message: string };

export type DialogStep =
  | { kind: "ask"; text: string }
  | { kind: "done"; response: McpElicitationResponse };

/**
 * Walks a pending MCP elicitation over a text channel, one field per message. Replies are parsed
 * into the form content the MCP server asked for.
 */
export class ElicitationDialog {
  readonly elicitation: PendingMcpElicitation;
  readonly #fields: McpElicitationField[];
  readonly #content: McpElicitationContent = {};
  #index = 0;

  constructor(elicitation: PendingMcpElicitation) {
    this.elicitation = elicitation;
    this.#fields = parseMcpElicitationFields(elicitation.requestedSchema);
  }

  get id(): string {
    return this.elicitation.id;
  }

  opening(): string {
    const { serverName, message } = this.elicitation;
    const cancelHint =
      this.#fields.length === 0 ? "" : `\n\nReply ${CANCEL.toUpperCase()} to stop at any point.`;

    return `${serverName} is asking:\n${message}\n\n${this.#question()}${cancelHint}`;
  }

  answer(text: string): DialogStep {
    const reply = text.trim();
    const word = reply.toLowerCase();

    if (word === CANCEL) {
      return { kind: "done", response: { action: "cancel" } };
    }

    const field = this.#fields[this.#index];

    if (field === undefined) {
      if (YES.has(word)) {
        return { kind: "done", response: { action: "accept", content: {} } };
      }

      if (NO.has(word)) {
        return { kind: "done", response: { action: "decline" } };
      }

      return { kind: "ask", text: "Reply YES to approve or NO to decline." };
    }

    const parsed = parseFieldAnswer(field, reply);
    const error =
      parsed.kind === "invalid" ? parsed.message : this.#validateField(field.name, parsed.value);

    if (error !== null) {
      return { kind: "ask", text: `${error}\n\n${this.#question()}` };
    }

    if (parsed.kind === "value" && parsed.value !== undefined) {
      this.#content[field.name] = parsed.value;
    }

    this.#index += 1;

    if (this.#index < this.#fields.length) {
      return { kind: "ask", text: this.#question() };
    }

    return { kind: "done", response: { action: "accept", content: { ...this.#content } } };
  }

  #validateField(name: string, value: McpElicitationValue | undefined): string | null {
    const property = this.elicitation.requestedSchema.properties[name];

    if (property === undefined || value === undefined) {
      return null;
    }

    return validateMcpElicitationContent(
      { type: "object", properties: { [name]: property } },
      { [name]: value },
    );
  }

  #question(): string {
    const field = this.#fields[this.#index];

    return field === undefined ? "Reply YES to approve or NO to decline." : fieldQuestion(field);
  }
}

function numbered(options: readonly McpElicitationSelectOption[]): string {
  return options.map((option, index) => `${index + 1}. ${option.label}`).join("\n");
}

function fieldQuestion(field: McpElicitationField): string {
  const heading =
    field.description === undefined ? field.label : `${field.label}: ${field.description}`;
  const skip = field.required ? "" : ` Reply ${SKIP.toUpperCase()} to leave it blank.`;

  switch (field.kind) {
    case "single_select":
      return `${heading}\n${numbered(field.options)}\nReply with a number.${skip}`;
    case "multi_select":
      return `${heading}\n${numbered(field.options)}\nReply with numbers separated by commas.${skip}`;
    case "boolean":
      return `${heading}\nReply YES or NO.${skip}`;
    case "number": {
      const range =
        field.minimum !== undefined && field.maximum !== undefined
          ? ` from ${field.minimum} to ${field.maximum}`
          : "";

      return `${heading}\nReply with a ${field.integer ? "whole number" : "number"}${range}.${skip}`;
    }
    case "string":
      return `${heading}\nReply with ${field.format === undefined ? "text" : `a ${field.format}`}.${skip}`;
    default: {
      const exhaustive: never = field;

      return exhaustive;
    }
  }
}

function pickOption(
  options: readonly McpElicitationSelectOption[],
  reply: string,
): string | undefined {
  const index = Number(reply);

  if (Number.isInteger(index) && index >= 1 && index <= options.length) {
    return options[index - 1]?.value;
  }

  const lowered = reply.toLowerCase();

  return options.find(
    (option) => option.label.toLowerCase() === lowered || option.value.toLowerCase() === lowered,
  )?.value;
}

export function parseFieldAnswer(field: McpElicitationField, reply: string): FieldAnswer {
  const word = reply.toLowerCase();

  if (!field.required && word === SKIP) {
    return { kind: "value", value: undefined };
  }

  switch (field.kind) {
    case "single_select": {
      const value = pickOption(field.options, reply);

      return value === undefined
        ? { kind: "invalid", message: "That isn't one of the options." }
        : { kind: "value", value };
    }
    case "multi_select": {
      const values = new Set<string>();

      for (const part of reply.split(",")) {
        const trimmed = part.trim();
        const value = trimmed === "" ? undefined : pickOption(field.options, trimmed);

        if (trimmed !== "" && value === undefined) {
          return { kind: "invalid", message: `"${trimmed}" isn't one of the options.` };
        }

        if (value !== undefined) {
          values.add(value);
        }
      }

      return { kind: "value", value: [...values] };
    }
    case "boolean":
      if (YES.has(word)) {
        return { kind: "value", value: true };
      }

      if (NO.has(word)) {
        return { kind: "value", value: false };
      }

      return { kind: "invalid", message: "Please answer YES or NO." };
    case "number": {
      const value = Number(reply);

      return !/^-?\d+(\.\d+)?$/.test(reply) || !Number.isFinite(value)
        ? { kind: "invalid", message: "That isn't a number." }
        : { kind: "value", value };
    }
    case "string":
      return reply === ""
        ? { kind: "invalid", message: "That message had no text." }
        : { kind: "value", value: reply };
    default: {
      const exhaustive: never = field;

      return exhaustive;
    }
  }
}
