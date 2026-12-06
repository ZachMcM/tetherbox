import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { TETHERBOX_UI_COMPONENT_NAMES } from "@tetherbox/core";

const componentLinePattern = /^- `(\w+)`: /gm;

test("render-ui skill lists every component from TETHERBOX_UI_COMPONENT_NAMES", async () => {
  const skill = await readFile(join(import.meta.dirname, "../skills/render-ui/SKILL.md"), "utf8");
  const documented = Array.from(skill.matchAll(componentLinePattern), (match) => match[1]);

  assert.deepEqual(documented, [...TETHERBOX_UI_COMPONENT_NAMES]);
});
