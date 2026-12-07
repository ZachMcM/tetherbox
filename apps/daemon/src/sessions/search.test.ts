import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionDigestMessage } from "@tetherbox/core";
import { findMessageSnippet } from "./search.ts";

function message(text: string): SessionDigestMessage {
  return { role: "user", text, timestamp: null };
}

describe("findMessageSnippet", () => {
  it("matches case-insensitively and returns the first matching message", () => {
    const snippet = findMessageSnippet(
      [message("nothing here"), message("Deploy the API"), message("deploy again")],
      "deploy",
    );

    assert.equal(snippet, "Deploy the API");
  });

  it("returns undefined when no message matches", () => {
    assert.equal(findMessageSnippet([message("hello")], "deploy"), undefined);
  });

  it("collapses whitespace and trims long text around the match with ellipses", () => {
    const text = `${"a ".repeat(60)}needle\n\n${"b ".repeat(100)}`;
    const snippet = findMessageSnippet([message(text)], "needle");

    assert.ok(snippet?.startsWith("…"));
    assert.ok(snippet?.endsWith("…"));
    assert.ok(snippet?.includes("needle b b"));
    assert.ok((snippet?.length ?? 0) <= 142);
  });
});
