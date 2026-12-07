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
  });

  it("keeps a long query inside the snippet", () => {
    const query = "x".repeat(150);
    const snippet = findMessageSnippet([message(`${"a ".repeat(60)}${query} tail`)], query);

    assert.ok(snippet?.includes(query));
  });

  it("matches queries with repeated whitespace against collapsed message text", () => {
    assert.equal(
      findMessageSnippet([message("run foo\n\n bar now")], "foo  bar"),
      "run foo bar now",
    );
  });

  it("treats regex metacharacters in the query literally", () => {
    assert.equal(findMessageSnippet([message("call fn(a.b)")], "fn(a.b)"), "call fn(a.b)");
    assert.equal(findMessageSnippet([message("call fnXaYb")], "fn(a.b)"), undefined);
  });
});
