import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mcpServerSchema } from "./mcp.ts";

describe("mcpServerSchema", () => {
  it("defaults exposure to deferred", () => {
    const server = mcpServerSchema.parse({ url: "https://mcp.example.com/mcp" });

    assert.equal(server.exposure, "deferred");
  });

  it("normalizes legacy codemode exposure values to deferred", () => {
    const server = mcpServerSchema.parse({
      url: "https://mcp.example.com/mcp",
      exposure: "codemode",
      toolExposure: {
        list_issues: "codemode",
        delete_issue: "hidden",
      },
    });

    assert.equal(server.exposure, "deferred");
    assert.deepEqual(server.toolExposure, {
      list_issues: "deferred",
      delete_issue: "hidden",
    });
  });
});
