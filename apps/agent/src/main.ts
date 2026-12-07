#!/usr/bin/env node
import { text } from "node:stream/consumers";
import { sanitizeErrorText, turnInputSchema, type TurnStreamEvent } from "@tetherbox/core";
import { runTurn } from "./session.ts";

const writeStdout = process.stdout.write.bind(process.stdout);

// stdout carries only newline-delimited TurnStreamEvent JSON for the daemon, so everything else
// goes to stderr.
process.stdout.write = process.stderr.write.bind(process.stderr);

function emit(event: TurnStreamEvent): void {
  writeStdout(`${JSON.stringify(event)}\n`);
}

const input = turnInputSchema.parse(JSON.parse(await text(process.stdin)));

try {
  await runTurn(input, emit);
} catch (error) {
  console.error(error);
  const rawMessage = error instanceof Error ? error.message : String(error);

  emit({
    kind: "turn_error",
    message: sanitizeErrorText(rawMessage),
    provider: input.model.provider,
    modelId: input.model.id,
  });
  process.exitCode = 1;
}
