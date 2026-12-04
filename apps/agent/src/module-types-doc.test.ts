import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

const exportedTypePattern = /^export (interface \w+ \{\n[\s\S]*?\n\}|type \w+ = [^\n]*;)$/gm;
const moduleTypesBlockPattern = /## Module types\n[\s\S]*?```ts\n([\s\S]*?)\n```/;

test("write-module skill lists the module types from @tetherbox/core", async () => {
  const [coreSource, skill] = await Promise.all([
    readFile(join(import.meta.dirname, "../../../packages/core/src/module.ts"), "utf8"),
    readFile(join(import.meta.dirname, "../skills/write-module/SKILL.md"), "utf8"),
  ]);
  const exportedTypes = Array.from(coreSource.matchAll(exportedTypePattern), (match) => match[1]);

  assert.equal(moduleTypesBlockPattern.exec(skill)?.[1], exportedTypes.join("\n\n"));
});
