import { formatToolPayload, isRecord } from "./transcript.ts";

export const CODEMODE_TOOL_NAME = "codemode";

const SCRIPT_RESULT_HEADER = /^Script (?:completed|failed)\nWall time [\d.]+ seconds\nOutput:\n/;

export function codemodeScript(args: unknown): string | undefined {
  return isRecord(args) && typeof args.code === "string" ? args.code : undefined;
}

export function codemodeCalledTools(result: unknown): string[] {
  if (!isRecord(result) || !isRecord(result.details) || !Array.isArray(result.details.calls)) {
    return [];
  }

  const names = result.details.calls.flatMap((call) =>
    isRecord(call) && typeof call.name === "string" ? [call.name] : [],
  );

  return [...new Set(names)];
}

export function codemodeOutput(result: unknown): string {
  return formatToolPayload(result).replace(SCRIPT_RESULT_HEADER, "").trim();
}
